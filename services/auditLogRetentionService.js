const database = require('../config/middleware/database');

const DEFAULT_RETENTION_DAYS = 180;
const DEFAULT_BATCH_SIZE = 500;
const MAX_BATCH_SIZE = 5000;

const retentionDays = (env = process.env) => {
  const configured = Number.parseInt(env.AUDIT_LOG_RETENTION_DAYS, 10);
  return Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_RETENTION_DAYS;
};

const batchSize = (env = process.env) => {
  const configured = Number.parseInt(env.AUDIT_LOG_RETENTION_BATCH_SIZE, 10);
  return Number.isFinite(configured) ? Math.max(1, Math.min(configured, MAX_BATCH_SIZE)) : DEFAULT_BATCH_SIZE;
};

const scrubCutoff = (days, now = new Date()) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

const createAuditLogRetentionService = ({ db = database } = {}) => {
  const scrubAuditLogs = async ({ days = retentionDays(), limit = batchSize(), dryRun = false, now = new Date() } = {}) => {
    if (!Number.isFinite(days) || days < 0) throw Object.assign(new Error('Invalid audit retention window'), { code: 'AUDIT_RETENTION_WINDOW_INVALID' });
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_BATCH_SIZE) throw Object.assign(new Error('Invalid audit retention batch'), { code: 'AUDIT_RETENTION_BATCH_INVALID' });
    if (days === 0) return { skipped: true, reason: 'RETENTION_DISABLED', candidates: 0, scrubbed: 0, dryRun };

    const cutoff = scrubCutoff(days, now);
    if (dryRun) {
      const candidates = await db.query(
        `SELECT id FROM audit_logs
         WHERE action='API Request' AND target_type='system' AND created_at < $1
           AND (ip_address IS NOT NULL OR user_agent IS NOT NULL OR metadata ? 'body' OR metadata ? 'query')
         ORDER BY created_at ASC
         LIMIT $2`,
        [cutoff, limit]
      );
      return { skipped: false, candidates: candidates.rows.length, scrubbed: 0, dryRun: true, cutoff: cutoff.toISOString() };
    }

    const result = await db.query(
      `WITH batch AS (
         SELECT id FROM audit_logs
         WHERE action='API Request' AND target_type='system' AND created_at < $1
           AND (ip_address IS NOT NULL OR user_agent IS NOT NULL OR metadata ? 'body' OR metadata ? 'query')
         ORDER BY created_at ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       UPDATE audit_logs l
       SET ip_address=NULL,
           user_agent=NULL,
           route=split_part(route, '?', 1),
           metadata=jsonb_strip_nulls(jsonb_build_object(
             'retention', 'redacted',
             'responseTimeMs', (COALESCE(l.metadata, '{}'::jsonb))->'responseTimeMs'
           ))
       FROM batch
       WHERE l.id=batch.id
       RETURNING l.id`,
      [cutoff, limit]
    );

    return { skipped: false, candidates: result.rows.length, scrubbed: result.rows.length, dryRun: false, cutoff: cutoff.toISOString() };
  };

  return { scrubAuditLogs };
};

const defaultService = createAuditLogRetentionService();

module.exports = {
  DEFAULT_RETENTION_DAYS,
  DEFAULT_BATCH_SIZE,
  MAX_BATCH_SIZE,
  retentionDays,
  batchSize,
  scrubCutoff,
  createAuditLogRetentionService,
  ...defaultService,
};
