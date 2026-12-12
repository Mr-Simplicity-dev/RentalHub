const cron = require('../services/backgroundJobRuntime').cron;
const logger = require('../config/utils/logger');
const { batchSize, retentionDays, scrubAuditLogs } = require('../services/auditLogRetentionService');

let running = false;

exports.startAuditLogRetentionJobs = () => cron.schedule('30 3 * * *', async () => {
  if (running) return;
  running = true;
  try {
    const days = retentionDays();
    if (days === 0) return;
    let scrubbed = 0;
    let batch = 0;
    while (batch < 100) {
      const result = await scrubAuditLogs({ days, limit: batchSize() });
      if (result.skipped || !result.candidates) break;
      scrubbed += result.scrubbed;
      batch += 1;
      if (result.candidates < batchSize()) break;
    }
    if (scrubbed) logger.info('Audit log retention scrubbed request metadata', { count: scrubbed });
  } finally {
    running = false;
  }
}, { name: 'audit-log-retention' });
