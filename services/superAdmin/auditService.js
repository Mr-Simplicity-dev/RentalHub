const { getOperationsAnalytics, getClientServiceAnalytics } = require('../operationsAnalytics');
const db = require('../../config/middleware/database');
const logger = require('../../config/utils/logger');
const deviceSessions = require('../deviceSessionService');
const { ensureVerificationAuditSchema } = require('./schemaHelpers');

// ================= AUDIT LOGS =================



// GET /api/super/logs

const getAuditLogs = async (req, res) => {

  try {

    const { rows } = await db.query(

      `SELECT l.*, u.full_name AS actor_name

       FROM audit_logs l

       LEFT JOIN users u ON u.id = l.actor_id

       ORDER BY l.created_at DESC

       LIMIT 500`

    );



    res.json({ success: true, logs: rows });

  } catch (err) {

    res.status(500).json({ message: 'Failed to load logs' });

  }

};



// GET /api/super/admin-monitor

// Returns recent admin actions from audit_logs with full actor details,

// specifically filtering to show actions performed by admin users.

const getAdminMonitor = async (req, res) => {

  try {

    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const requestedOffset = Number.parseInt(req.query.offset, 10);
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(requestedLimit, 200))
      : 100;
    const offset = Number.isFinite(requestedOffset)
      ? Math.max(requestedOffset, 0)
      : 0;


    // Admin user types we want to monitor

    const adminTypes = [

      'admin', 'lga_admin', 'super_admin',

      'financial_admin', 'lga_financial_admin', 'super_financial_admin',

      'state_admin', 'state_financial_admin',

      'lga_support_admin', 'state_support_admin', 'super_support_admin',

      'recruitment_admin',

      'state_lawyer', 'super_lawyer', 'state_lawyer_admin', 'super_lawyer_admin',
      'fumigation_admin', 'lga_fumigation_admin', 'state_fumigation_admin', 'super_fumigation_admin',

      'transportation_admin', 'lga_transportation_admin', 'state_transportation_admin', 'super_transportation_admin',

    ];



    const { rows } = await db.query(

      `SELECT l.id, l.action, l.target_type, l.target_id, l.metadata, l.ip_address, l.created_at,

              u.id AS actor_id, u.full_name AS actor_name, u.email AS actor_email, u.user_type AS actor_role

       FROM audit_logs l

       INNER JOIN users u ON u.id = l.actor_id

       WHERE u.user_type = ANY($1::text[])

       ORDER BY l.created_at DESC

       LIMIT $2 OFFSET $3`,

      [adminTypes, limit, offset]

    );



    // Get total count

    const countResult = await db.query(

      `SELECT COUNT(*) AS total

       FROM audit_logs l

       INNER JOIN users u ON u.id = l.actor_id

       WHERE u.user_type = ANY($1::text[])`,

      [adminTypes]

    );



    res.json({

      success: true,

      data: rows,

      pagination: {

        total: parseInt(countResult.rows[0].total) || 0,

        limit,

        offset,

      },

    });

  } catch (err) {

    req.logger.error('Get admin monitor error:', err);

    res.status(500).json({ message: 'Failed to load admin activity' });

  }

};



// GET /api/super/security-devices
// Read-only security console: browser sessions, app devices and shared fingerprints.
const getSecurityDevices = async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, private');
    const { view, q, limit, offset, key } = req.query;
    const data = view === 'devices' || view === 'history'
      ? await deviceSessions.listInventory({ q, limit, offset, key: view === 'history' ? key || '' : null })
      : await deviceSessions.listAdmin({ q, limit });
    res.json({ success: true, data });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    req.logger.error('Get security devices error:', err);
    res.status(500).json({ message: 'Failed to load security devices' });
  }
};

const adminRevokeSecuritySession = async (req, res) => {
  try {
    const data = await deviceSessions.adminRevokeSession(req.params.sessionId);
    res.json({ success: true, data });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: err.code, message: err.message });
    req.logger.error('Admin revoke security session error:', err);
    res.status(500).json({ message: 'Failed to revoke session' });
  }
};

const adminRemoveSecurityDevice = async (req, res) => {
  try {
    const data = await deviceSessions.adminRemoveAppDevice(req.params.deviceId);
    res.json({ success: true, data });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: err.code, message: err.message });
    req.logger.error('Admin remove security device error:', err);
    res.status(500).json({ message: 'Failed to remove app device' });
  }
};

// ================= ANALYTICS =================
// GET /api/super/analytics

// Range presets. `all` preserves the original all-time behaviour.
const ANALYTICS_RANGES = {
  today: { start: "date_trunc('day', NOW())", bucket: 'hour', step: "INTERVAL '1 hour'", span: "INTERVAL '23 hours'", format: 'HH24:00' },
  week: { start: "date_trunc('week', NOW())", bucket: 'day', step: "INTERVAL '1 day'", span: "INTERVAL '6 days'", format: 'Dy DD Mon' },
  month: { start: "date_trunc('month', NOW())", bucket: 'day', step: "INTERVAL '1 day'", span: null, format: 'DD Mon' },
  all: { start: null, bucket: 'month', step: "INTERVAL '1 month'", span: "INTERVAL '5 months'", format: 'Mon YYYY' },
};


// Meaningful recent events for the mockup Recent Activity panel:
// leases, applications, maintenance/support, payments, users, properties.
// Each source is isolated so a missing/renamed table never breaks analytics.
const getRecentActivity = async () => {
  const sources = [
    `SELECT 'lease' AS type, 'New lease signed' AS title,
            COALESCE(p.title, t.full_name, 'Tenancy agreement') AS detail,
            COALESCE(a.move_in_confirmed_at, a.created_at) AS created_at
       FROM tenancy_agreements a
       LEFT JOIN properties p ON p.id = a.property_id
       LEFT JOIN users t ON t.id = a.tenant_id
      ORDER BY COALESCE(a.move_in_confirmed_at, a.created_at) DESC LIMIT 4`,
    `SELECT 'application' AS type, 'New tenant application' AS title,
            COALESCE(u.full_name || ' · ', '') || COALESCE(p.title, 'Property') AS detail,
            a.created_at
       FROM applications a
       LEFT JOIN properties p ON p.id = a.property_id
       LEFT JOIN users u ON u.id = a.tenant_id
      ORDER BY a.created_at DESC LIMIT 4`,
    `SELECT 'maintenance' AS type, 'Maintenance completed' AS title,
            COALESCE(p.title, dr.report_title, 'Property report') AS detail,
            COALESCE(dr.published_at, dr.created_at) AS created_at
       FROM property_damage_reports dr
       LEFT JOIN properties p ON p.id = dr.property_id
      ORDER BY COALESCE(dr.published_at, dr.created_at) DESC LIMIT 4`,
    `SELECT 'payment' AS type, 'Payment received' AS title,
            COALESCE(u.full_name || ' · ', '') || '₦' || TO_CHAR(p.amount, 'FM999,999,999') AS detail,
            COALESCE(p.completed_at, p.created_at) AS created_at
       FROM payments p
       LEFT JOIN users u ON u.id = p.user_id
      WHERE p.payment_status = 'completed'
      ORDER BY COALESCE(p.completed_at, p.created_at) DESC LIMIT 4`,
    `SELECT 'user' AS type, 'New user registered' AS title,
            COALESCE(full_name, 'User') || ' · ' || REPLACE(COALESCE(user_type, 'user'), '_', ' ') AS detail,
            created_at
       FROM users WHERE deleted_at IS NULL
      ORDER BY created_at DESC LIMIT 4`,
    `SELECT 'property' AS type, 'New property listed' AS title,
            COALESCE(title, 'Property') AS detail, created_at
       FROM properties ORDER BY created_at DESC LIMIT 4`,
  ];
  const settled = await Promise.allSettled(sources.map((q) => db.query(q)));
  return settled
    .flatMap((r) => (r.status === 'fulfilled' ? r.value.rows : []))
    .filter((r) => r.created_at)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 8);
};


// Shortcut-card counts: every overview shortcut card shows a real count
// (0 when there is no information yet / table not migrated), never a
// category label. Each source is isolated so one missing table = 0.
const SHORTCUT_COUNT_QUERIES = {
  call_settings: `SELECT COUNT(*)::INT AS count FROM call_sessions`,
  overview: `SELECT COUNT(*)::INT AS count FROM properties`,
  users: `SELECT COUNT(*)::INT AS count FROM users WHERE deleted_at IS NULL`,
  verifications: `SELECT COUNT(*)::INT AS count FROM users WHERE identity_verified = TRUE AND deleted_at IS NULL`,
  staff_identity: `SELECT COUNT(*)::INT AS count FROM staff_identities`,
  properties: `SELECT COUNT(*)::INT AS count FROM properties`,
  property_requests: `SELECT COUNT(*)::INT AS count FROM tenant_property_alerts`,
  pricing: `SELECT COUNT(*)::INT AS count FROM location_pricing_rules`,
  calculator_fees: `SELECT COUNT(*)::INT AS count FROM rent_calculator_fees`,
  rent_savings_fees: `SELECT COUNT(*)::INT AS count FROM rent_savings_setup_fees`,
  rent_savings_withdrawals: `SELECT COUNT(*)::INT AS count FROM rent_savings_early_withdrawals`,
  registration_access: `SELECT COUNT(*)::INT AS count FROM location_registration_access_rules`,
  transportation_tracking: `SELECT COUNT(*)::INT AS count FROM transportation_bookings`,
  broadcast: `SELECT COUNT(*)::INT AS count FROM broadcasts`,
  ad_spaces: `SELECT COUNT(*)::INT AS count FROM ad_spaces`,
  email_marketing: `SELECT COUNT(*)::INT AS count FROM email_campaigns`,
  sms_marketing: `SELECT COUNT(*)::INT AS count FROM sms_campaigns`,
  whatsapp_marketing: `SELECT COUNT(*)::INT AS count FROM whatsapp_campaigns`,
  platform_ratings: `SELECT COUNT(*)::INT AS count FROM platform_service_ratings`,
  flags: `SELECT COUNT(*)::INT AS count FROM feature_flags`,
  fraud: `SELECT COUNT(*)::INT AS count FROM fraud_flags`,
  lawyer_invites: `SELECT COUNT(*)::INT AS count FROM lawyer_invites`,
  platform_lawyers: `SELECT COUNT(*)::INT AS count FROM users WHERE user_type ILIKE '%lawyer%' AND deleted_at IS NULL`,
  platform_agents: `SELECT COUNT(*)::INT AS count FROM users WHERE user_type ILIKE '%agent%' AND deleted_at IS NULL`,
  lawyer_activity: `SELECT COUNT(*)::INT AS count FROM audit_logs l JOIN users u ON u.id = l.actor_id WHERE u.user_type ILIKE '%lawyer%'`,
  security_devices: `SELECT COUNT(*)::INT AS count FROM authentication_sessions`,
  analytics: `SELECT COUNT(*)::INT AS count FROM audit_logs`,
  reports: `SELECT COUNT(*)::INT AS count FROM reports`,
  logs: `SELECT COUNT(*)::INT AS count FROM audit_logs`,
  recruitment: `SELECT COUNT(*)::INT AS count FROM recruitment_applications`,
  admin: `SELECT COUNT(*)::INT AS count FROM users WHERE user_type ILIKE '%admin%' AND deleted_at IS NULL`,
  admin_monitor: `SELECT COUNT(*)::INT AS count FROM audit_logs l JOIN users u ON u.id = l.actor_id WHERE u.user_type ILIKE '%admin%'`,
  pending_approvals: `SELECT COUNT(*)::INT AS count FROM users WHERE approval_status = 'pending' AND deleted_at IS NULL`,
  commission_config: `SELECT COUNT(*)::INT AS count FROM commission_config`,
  bank_transfers: `SELECT COUNT(*)::INT AS count FROM bank_transfer_payments`,
  virtual_accounts: `SELECT COUNT(*)::INT AS count FROM virtual_accounts`,
  bank_accounts: `SELECT COUNT(*)::INT AS count FROM bank_accounts`,
  survey: `SELECT COUNT(*)::INT AS count FROM survey_responses`,
  diaspora: `SELECT COUNT(*)::INT AS count FROM users WHERE registration_tier = 'diaspora' AND deleted_at IS NULL`,
  appeals: `SELECT COUNT(*)::INT AS count FROM admin_appeals`,
};
const getShortcutCounts = async () => {
  const entries = Object.entries(SHORTCUT_COUNT_QUERIES);
  const settled = await Promise.allSettled(entries.map(([, q]) => db.query(q)));
  const counts = {};
  entries.forEach(([name], i) => {
    counts[name] = settled[i].status === 'fulfilled'
      ? Number(settled[i].value.rows[0]?.count) || 0
      : 0;
  });
  return counts;
};

const getAnalytics = async (req, res) => {
  try {

    await ensureVerificationAuditSchema();



    const requestedRange = String(req.query.range || 'all').toLowerCase();
    const range = ANALYTICS_RANGES[requestedRange] ? requestedRange : 'all';
    const config = ANALYTICS_RANGES[range];
    const start = config.start;

    const usersFilter = start ? `created_at >= ${start}` : 'TRUE';
    const propertiesFilter = start ? `p.created_at >= ${start}` : 'TRUE';
    const applicationsFilter = start ? `a.created_at >= ${start}` : 'TRUE';
    const verifiedFilter = start
      ? `COALESCE(identity_verified_at, created_at) >= ${start}`
      : 'TRUE';
    const growthStart = config.span
      ? `date_trunc('${config.bucket}', NOW()) - ${config.span}`
      : `date_trunc('month', NOW())`;

    const [operations, clientServices, users, properties, apps, verified, byState, userGrowth, revenueByMonth] = await Promise.all([
      getOperationsAnalytics(range),
      getClientServiceAnalytics(range),
      db.query(

        `SELECT user_type AS role, COUNT(*)::INT AS count

         FROM users

         WHERE deleted_at IS NULL AND ${usersFilter}

         GROUP BY user_type`

      ),

      db.query(`SELECT COUNT(*) FROM properties p WHERE ${propertiesFilter}`),

      db.query(`SELECT COUNT(*) FROM applications a WHERE ${applicationsFilter}`),

      db.query(

        `SELECT COUNT(*)

         FROM users

         WHERE identity_verified = TRUE

           AND deleted_at IS NULL

           AND ${verifiedFilter}`

      ),

      db.query(

        `SELECT

           COALESCE(s.state_name, 'Unknown') AS state,

           COUNT(*)::INT AS count

         FROM properties p

         LEFT JOIN states s ON s.id = p.state_id

         WHERE ${propertiesFilter}

         GROUP BY COALESCE(s.state_name, 'Unknown')

         ORDER BY COUNT(*) DESC`

      ),

      db.query(

        `WITH buckets AS (

           SELECT generate_series(

             ${growthStart},

             date_trunc('${config.bucket}', NOW()),

             ${config.step}

           ) AS bucket_start

         )

         SELECT

           TO_CHAR(b.bucket_start, '${config.format}') AS month,

           COALESCE(COUNT(u.id), 0)::INT AS users

         FROM buckets b

         LEFT JOIN users u

           ON date_trunc('${config.bucket}', u.created_at) = b.bucket_start

          AND u.deleted_at IS NULL

         GROUP BY b.bucket_start

         ORDER BY b.bucket_start`

      ),

      // Real platform revenue: completed payments (same definition as

      // paymentUtils.getPaymentStats total_revenue), last 12 calendar (1 year)

      // months including zero months so the chart axis is continuous.

      db.query(

        `WITH buckets AS (

           SELECT generate_series(

             date_trunc('month', NOW()) - INTERVAL '11 months',

             date_trunc('month', NOW()),

             INTERVAL '1 month'

           ) AS bucket_start

         )

         SELECT

           TO_CHAR(b.bucket_start, 'Mon YYYY') AS month,

           COALESCE(SUM(p.amount), 0)::FLOAT AS revenue,

           COUNT(p.id)::INT AS transactions

         FROM buckets b

         LEFT JOIN payments p

           ON date_trunc('month', COALESCE(p.completed_at, p.created_at)) = b.bucket_start

          AND p.payment_status = 'completed'

         GROUP BY b.bucket_start

         ORDER BY b.bucket_start`

      )

    ]);



    res.json({

      success: true,

      data: {

        range,

        usersByRole: users.rows,

        totalProperties: Number(properties.rows[0].count),

        totalApplications: Number(apps.rows[0].count),

        verifiedUsers: Number(verified.rows[0].count),

        propertiesByState: byState.rows,
        operations: { ...operations, client_services: clientServices },
        userGrowth: userGrowth.rows,

        revenueByMonth: revenueByMonth.rows,
        recentActivity: await getRecentActivity(),
        shortcutCounts: await getShortcutCounts()

      }

    });

  } catch (err) {

    req.logger.error(err);

    res.status(500).json({ message: 'Failed to load analytics' });

  }

};


module.exports = {
  getAuditLogs,
  getAdminMonitor,
  getSecurityDevices,
  adminRevokeSecuritySession,
  adminRemoveSecurityDevice,
  getAnalytics,
};

