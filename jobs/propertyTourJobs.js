const {timeout:setTimeout}=require('../services/backgroundJobRuntime');
const {interval:setInterval}=require('../services/backgroundJobRuntime');
const db = require('../config/middleware/database');
const logger = require('../config/utils/logger');
const { generatePropertyTour } = require('../config/utils/propertyTourService');

/**
 * Automatic property tour videos.
 *
 * Encoding is slow, so it never happens inside the landlord's request. The
 * listing is published immediately and the video is attached a minute or two
 * later by this sweep.
 *
 * Work is tracked in property_tour_jobs so a failure is retried rather than
 * silently dropped, and so a property is not re-encoded on every tick.
 */

const MAX_ATTEMPTS = Math.max(1, Number(process.env.PROPERTY_TOUR_MAX_ATTEMPTS) || 3);
const BATCH_SIZE = Math.max(1, Math.min(10, Math.floor(Number(process.env.PROPERTY_TOUR_BATCH_SIZE) || 3)));
const STALE_MINUTES = Math.max(120, Math.min(1440, Math.floor(Number(process.env.PROPERTY_TOUR_STALE_MINUTES) || 120)));

let schemaReady = false, schemaTask = null;

const initializeTourJobSchema = async () => {

  await db.query(`
    CREATE TABLE IF NOT EXISTS property_tour_jobs (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      force_refresh BOOLEAN NOT NULL DEFAULT FALSE,
      request_version INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (property_id)
    )
  `);

  await db.query(`
    ALTER TABLE property_tour_jobs
      ADD COLUMN IF NOT EXISTS force_refresh BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS request_version INTEGER NOT NULL DEFAULT 0
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_property_tour_jobs_status
      ON property_tour_jobs(status, updated_at ASC)
  `);

  await db.query(`CREATE INDEX IF NOT EXISTS idx_property_tour_jobs_pending_order
      ON property_tour_jobs(created_at, id) WHERE status = 'pending'`);
  schemaReady = true;
};
const ensureTourJobSchema = async () => {
  if (schemaReady) return;
  if (!schemaTask) schemaTask = initializeTourJobSchema().finally(() => { schemaTask = null; });
  return schemaTask;
};

const isGeneratedTourUrl = (url) => /\/property_tour_/i.test(String(url || ''));

/** Queue a property for a tour video. Safe to call more than once. */
const enqueuePropertyTour = async (propertyId, { force = false } = {}) => {
  const id = Number(propertyId);
  if (!Number.isInteger(id) || id <= 0) return false;

  try {
    await ensureTourJobSchema();
    await db.query(
      `INSERT INTO property_tour_jobs (property_id, status, force_refresh)
       VALUES ($1, 'pending', $2)
       ON CONFLICT (property_id) DO UPDATE
       SET status = CASE
             WHEN property_tour_jobs.status = 'processing' THEN 'processing'
             ELSE 'pending'
           END,
           force_refresh = property_tour_jobs.force_refresh OR EXCLUDED.force_refresh,
           request_version = property_tour_jobs.request_version +
             CASE WHEN EXCLUDED.force_refresh THEN 1 ELSE 0 END,
           attempts = CASE
             WHEN property_tour_jobs.status = 'processing' THEN property_tour_jobs.attempts
             ELSE 0
           END,
           last_error = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE property_tour_jobs.status <> 'done' OR EXCLUDED.force_refresh`,
      [id, Boolean(force)]
    );
    return true;
  } catch (error) {
    logger.warn(`Could not queue property tour for #${id}: ${error.message}`);
    return false;
  }
};

const claimJobs = async (limit, excluded = []) => {
  // Claim atomically so two pm2 workers never encode the same property.
  const result = await db.query(
    `UPDATE property_tour_jobs
     SET status = 'processing',
         attempts = attempts + 1,
         updated_at = CURRENT_TIMESTAMP
     WHERE id IN (
       SELECT id FROM property_tour_jobs
       WHERE status = 'pending'
         AND attempts < $1
         AND NOT (id = ANY($3::int[]))
         AND EXISTS (
           SELECT 1 FROM properties p WHERE p.id = property_tour_jobs.property_id
             AND p.deleted_at IS NULL
             AND (
               (p.tour_expected_clip_count IS NOT NULL AND
                (SELECT COUNT(*) FROM property_clips c WHERE c.property_id=p.id) >= p.tour_expected_clip_count)
               OR (p.tour_expected_clip_count IS NULL AND property_tour_jobs.updated_at <= NOW() - INTERVAL '2 minutes')
             )
         )
       ORDER BY created_at ASC, id ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, property_id, attempts, force_refresh, request_version`,
    [MAX_ATTEMPTS, limit, excluded]
  );

  return result.rows;
};

let running = false;
const recoverInterruptedJobs = async () => {
  await db.query(`
    UPDATE property_tour_jobs
    SET status = CASE WHEN attempts >= $1 THEN 'failed' ELSE 'pending' END,
        last_error = 'Interrupted video processing; recovered by worker',
        updated_at = CURRENT_TIMESTAMP
    WHERE status = 'processing' AND updated_at < NOW() - ($2 * INTERVAL '1 minute')
  `, [MAX_ATTEMPTS, STALE_MINUTES]);
};

const runPropertyTourJobs = async ({ canStart = () => true, concurrency = 1 } = {}) => {
  if (running) return { skipped: true, reason: 'TOUR_ALREADY_RUNNING' };
  running = true;
  try {
    await ensureTourJobSchema();
    await recoverInterruptedJobs();
    let processed = 0, succeeded = 0;
    const attempted = [];
    let waitingForCapacity = false;
    const maxParallel = Math.max(1, Math.min(2, Math.floor(Number(concurrency) || 1)));
    const processJob = async (job) => {
      processed += 1;
      let produced = false;
      try {
        const current = await db.query('SELECT video_url FROM properties WHERE id = $1', [job.property_id]);
        const currentVideo = current.rows[0]?.video_url;
        const forceRefresh = Boolean(job.force_refresh);
        const canReplaceGeneratedTour = forceRefresh && isGeneratedTourUrl(currentVideo);

        if (currentVideo && !canReplaceGeneratedTour) produced = true;
        else produced = await generatePropertyTour({
          propertyId: job.property_id,
          force: canReplaceGeneratedTour,
          requestVersion: Number(job.request_version) || 0,
          logger,
        });
      } catch (error) {
        logger.warn('Property tour attempt failed', { code: error.code || 'TOUR_FAILED' });
      }

      // A clip or photo may have arrived while this render was running. Keep
      // the job pending so that new evidence is included in the next pass.
      const claimedVersion = Number(job.request_version) || 0;
      const latest = await db.query(
        'SELECT force_refresh, request_version FROM property_tour_jobs WHERE id = $1',
        [job.id]
      );
      const requestedAgain =
        Boolean(latest.rows[0]?.force_refresh) &&
        Number(latest.rows[0]?.request_version) > claimedVersion;
      if (requestedAgain) {
        if (produced) succeeded += 1;
        await db.query(
          `UPDATE property_tour_jobs
           SET status = 'pending', attempts = 0, last_error = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [job.id]
        );
        return;
      }

      if (produced) {
        succeeded += 1;
        await db.query(
          `UPDATE property_tour_jobs
           SET status = 'done', force_refresh = FALSE, last_error = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND request_version = $2`,
          [job.id, claimedVersion]
        );
      } else {
        const exhausted = Number(job.attempts) >= MAX_ATTEMPTS;
        await db.query(
          `UPDATE property_tour_jobs SET status = $1, last_error = $2,
           updated_at = CURRENT_TIMESTAMP WHERE id = $3 AND request_version = $4`,
          [exhausted ? 'failed' : 'pending',
            exhausted ? 'Video could not be generated after repeated attempts' : 'Attempt did not produce a video; will retry',
            job.id, claimedVersion]
        );
      }
      await db.query(
        `UPDATE property_tour_jobs SET status='pending', attempts=0, updated_at=CURRENT_TIMESTAMP
         WHERE id=$1 AND request_version > $2 AND status='processing'`,
        [job.id, claimedVersion]
      );
    };
    for (let index = 0; index < BATCH_SIZE;) {
      const group = [];
      while (group.length < maxParallel && index < BATCH_SIZE) {
        if (!await canStart({ reservedJobs: group.length })) { waitingForCapacity = true; break; }
        const [job] = await claimJobs(1, attempted);
        if (!job) break;
        attempted.push(job.id);
        group.push(job);
        index++;
      }
      if (!group.length) break;
      const outcomes = await Promise.allSettled(group.map(processJob));
      const failed = outcomes.find(outcome=>outcome.status==='rejected');
      if (failed) throw failed.reason;
    }
    return !processed && waitingForCapacity ? { skipped: true, reason: 'TOUR_WAITING_FOR_CAPACITY' } : { processed, succeeded };
  } catch (error) {
    logger.error('Property tour job error:', error);
    return { processed: 0, succeeded: 0, errors: 1 };
  } finally {
    running = false;
  }
};

let started = false;

const startPropertyTourJobs = () => {
  if (started || process.env.PROPERTY_TOUR_EXTERNAL_WORKERS === 'true') return;
  started = true;

  // Only one worker should own the timer in a pm2 cluster.


  const intervalMs =
    Math.max(30, Number(process.env.PROPERTY_TOUR_TICK_SECONDS) || 120) * 1000;

  const timer = setInterval(() => {
    return runPropertyTourJobs({ canStart: require("../services/callCapacityService").canStartTourWithCalls, concurrency: Number(process.env.PROPERTY_TOUR_CONCURRENCY) || 2 });
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  setTimeout(() => {
    return runPropertyTourJobs({ canStart: require("../services/callCapacityService").canStartTourWithCalls, concurrency: Number(process.env.PROPERTY_TOUR_CONCURRENCY) || 2 });
  }, 45000).unref?.();
};

module.exports = {
  startPropertyTourJobs,
  runPropertyTourJobs,
  enqueuePropertyTour,
  ensureTourJobSchema,
  isGeneratedTourUrl,
  MAX_ATTEMPTS,
};
