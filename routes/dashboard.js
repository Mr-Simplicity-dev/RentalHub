const express = require("express");
const router = express.Router();
const db = require("../config/middleware/database");
const { authenticate, isTenant, isLandlord } = require("../config/middleware/auth");

let tenantDashboardSchemaReady = false;
let lawyerInviteDashboardSchemaReady = false;
let propertyLocationColumnsReady = false;
let tenancyWorkflowDashboardSchemaReady = false;

const SUPPORT_METRIC_ROLES = new Set([
  'super_admin',
  'super_support_admin',
  'state_support_admin',
  'lga_support_admin',
]);

const requireSupportMetricsAccess = (req, res, next) => {
  const role = String(req.user?.user_type || '').toLowerCase();
  if (SUPPORT_METRIC_ROLES.has(role)) return next();

  return res.status(403).json({
    success: false,
    message: 'Support admin access required',
  });
};

const ensureTenantDashboardSchema = async () => {
  if (tenantDashboardSchemaReady) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS tenant_property_unlocks (
      id SERIAL PRIMARY KEY,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
      transaction_reference VARCHAR(120),
      unlocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (tenant_id, property_id)
    );
  `);

  tenantDashboardSchemaReady = true;
};

const ensureLawyerInviteDashboardSchema = async () => {
  if (lawyerInviteDashboardSchemaReady) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS lawyer_invites (
      id SERIAL PRIMARY KEY,
      client_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lawyer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      lawyer_email VARCHAR(255) NOT NULL,
      token_hash VARCHAR(64) NOT NULL UNIQUE,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      expires_at TIMESTAMP NOT NULL,
      accepted_at TIMESTAMP,
      last_sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      resent_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_lawyer_invites_client
      ON lawyer_invites(client_user_id);
  `);

  lawyerInviteDashboardSchemaReady = true;
};

const ensurePropertyLocationColumns = async () => {
  if (propertyLocationColumnsReady) return;

  await db.query(`
    ALTER TABLE properties
    ADD COLUMN IF NOT EXISTS latitude DECIMAL(10, 8),
    ADD COLUMN IF NOT EXISTS longitude DECIMAL(11, 8);
  `);

  propertyLocationColumnsReady = true;
};

const ensureTenancyWorkflowDashboardSchema = async () => {
  if (tenancyWorkflowDashboardSchemaReady) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS refund_requests (
      id SERIAL PRIMARY KEY,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      landlord_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      amount DECIMAL(12,2) NOT NULL,
      reason VARCHAR(100) NOT NULL,
      details TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TIMESTAMP,
      refunded_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      landlord_note TEXT,
      refund_type VARCHAR(20) NOT NULL DEFAULT 'full',
      refund_months INTEGER,
      approved_amount NUMERIC(12,2)
    );

    CREATE TABLE IF NOT EXISTS tenancy_adjustment_requests (
      id SERIAL PRIMARY KEY,
      request_type VARCHAR(30) NOT NULL DEFAULT 'grace_period',
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      landlord_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      tenancy_expires_at TIMESTAMP,
      requested_duration_days INTEGER,
      requested_duration_months INTEGER,
      approved_duration_days INTEGER,
      approved_duration_months INTEGER,
      tenant_note TEXT,
      landlord_note TEXT,
      admin_note TEXT,
      feature_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      enabled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      enabled_at TIMESTAMP,
      status VARCHAR(30) NOT NULL DEFAULT 'pending_admin_review',
      grace_ends_at TIMESTAMP,
      requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TIMESTAMP,
      landlord_reviewed_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE refund_requests
      ADD COLUMN IF NOT EXISTS request_category VARCHAR(40) NOT NULL DEFAULT 'standard_refund',
      ADD COLUMN IF NOT EXISTS refund_due_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS feature_enabled BOOLEAN NOT NULL DEFAULT FALSE;
  `);

  tenancyWorkflowDashboardSchemaReady = true;
};

// =====================================================
//               SUPPORT DASHBOARD METRICS
// =====================================================

router.get("/metrics", authenticate, requireSupportMetricsAccess, async (req, res) => {
  try {
    const [users, properties, applications, payments] = await Promise.all([
      db.query(
        `SELECT
           COUNT(*)::INT AS total,
           COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::INT AS today,
           COUNT(*) FILTER (WHERE is_active IS DISTINCT FROM FALSE)::INT AS active
         FROM users`
      ),
      db.query(
        `SELECT
           COUNT(*)::INT AS total,
           COUNT(*) FILTER (WHERE is_verified = TRUE)::INT AS verified,
           COUNT(*) FILTER (WHERE is_available = TRUE)::INT AS available
         FROM properties`
      ),
      db.query(
        `SELECT
           COUNT(*)::INT AS total,
           COUNT(*) FILTER (WHERE status = 'pending')::INT AS pending,
           COUNT(*) FILTER (WHERE status = 'approved')::INT AS approved
         FROM applications`
      ),
      db.query(
        `SELECT
           COUNT(*) FILTER (WHERE payment_status = 'completed')::INT AS completed_count,
           COALESCE(SUM(amount) FILTER (WHERE payment_status = 'completed'), 0)::NUMERIC AS completed_amount
         FROM payments`
      ),
    ]);

    res.json({
      success: true,
      data: {
        users: users.rows[0] || {},
        properties: properties.rows[0] || {},
        applications: applications.rows[0] || {},
        payments: payments.rows[0] || {},
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    req.logger.error("Support dashboard metrics error:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard metrics",
    });
  }
});

// =====================================================
//                 TENANT DASHBOARD STATS
// =====================================================

router.get("/tenant/stats", authenticate, isTenant, async (req, res) => {
  try {
    await ensureTenantDashboardSchema();
    await ensureLawyerInviteDashboardSchema();
    await ensureTenancyWorkflowDashboardSchema();
    const userId = req.user.id;

    const stats = await db.query(
      `SELECT 
        (
          SELECT COUNT(*)
          FROM saved_properties sp
          JOIN properties p ON sp.property_id = p.id
          WHERE sp.tenant_id = $1
            AND p.is_available = TRUE
            AND p.is_verified = TRUE
        ) AS saved_properties_count,
        (SELECT COUNT(*) FROM applications WHERE tenant_id = $1) AS total_applications,
        (SELECT COUNT(*) FROM tenant_property_unlocks WHERE tenant_id = $1) AS unlocked_properties_count,
        (SELECT COUNT(*) FROM refund_requests WHERE tenant_id = $1) AS refund_requests_count,
        (
          SELECT COUNT(*)
          FROM tenancy_adjustment_requests
          WHERE tenant_id = $1
            AND request_type = 'grace_period'
        ) AS grace_period_requests_count,
        (
          SELECT MIN(refund_due_at)
          FROM refund_requests
          WHERE tenant_id = $1
            AND request_category = 'early_exit_refund'
            AND status IN ('pending', 'approved')
            AND refund_due_at IS NOT NULL
        ) AS next_refund_due_at,
        (
          SELECT MIN(grace_ends_at)
          FROM tenancy_adjustment_requests
          WHERE tenant_id = $1
            AND request_type = 'grace_period'
            AND status = 'landlord_approved'
            AND grace_ends_at IS NOT NULL
        ) AS next_grace_ends_at,
        (SELECT COUNT(*) FROM messages WHERE receiver_id = $1 AND is_read = FALSE) AS unread_messages,
        (SELECT subscription_expires_at FROM users WHERE id = $1) AS subscription_expires_at,
        (
          SELECT lawyer_email
          FROM lawyer_invites
          WHERE client_user_id = $1
          ORDER BY created_at DESC
          LIMIT 1
        ) AS lawyer_email,
        (CASE
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
              AND li.status = 'accepted'
          ) THEN 'accepted'
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
              AND li.status = 'pending'
              AND li.expires_at >= NOW()
          ) THEN 'pending'
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
              AND li.status = 'pending'
              AND li.expires_at < NOW()
          ) THEN 'not_accepted'
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
          ) THEN 'not_accepted'
          ELSE 'not_sent'
        END) AS lawyer_invite_status,
        (
          SELECT MAX(accepted_at)
          FROM lawyer_invites
          WHERE client_user_id = $1
        ) AS lawyer_invite_accepted_at,
        (
          SELECT MAX(expires_at)
          FROM lawyer_invites
          WHERE client_user_id = $1
        ) AS lawyer_invite_expires_at`,
      [userId]
    );

    res.json({ success: true, data: stats.rows[0] });
  } catch (error) {
    req.logger.error("Tenant dashboard stats error:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch tenant statistics",
    });
  }
});

// =====================================================
//       TENANT PAID PROPERTY LOCATIONS FOR MAPS
// =====================================================

router.get("/tenant/paid-property-locations", authenticate, isTenant, async (req, res) => {
  try {
    await ensureTenantDashboardSchema();
    await ensurePropertyLocationColumns();

    const userId = req.user.id;
    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(Math.max(parsedLimit, 1), 50)
      : 6;

    const locations = await db.query(
      `WITH tenant_property_candidates AS (
        SELECT
          tu.property_id,
          tu.unlocked_at AS activity_at,
          'property_unlock'::text AS source_type,
          FALSE AS rent_paid,
          FALSE AS rent_pending
        FROM tenant_property_unlocks tu
        WHERE tu.tenant_id = $1

        UNION ALL

        SELECT
          sp.property_id,
          sp.created_at AS activity_at,
          'saved_property'::text AS source_type,
          FALSE AS rent_paid,
          FALSE AS rent_pending
        FROM saved_properties sp
        WHERE sp.tenant_id = $1

        UNION ALL

        SELECT
          p.property_id,
          COALESCE(p.completed_at, p.created_at) AS activity_at,
          p.payment_type AS source_type,
          p.payment_type = 'rent_payment' AND p.payment_status = 'completed' AS rent_paid,
          p.payment_type = 'rent_payment' AND p.payment_status = 'pending' AS rent_pending
        FROM payments p
        WHERE p.user_id = $1
          AND p.payment_type IN ('property_unlock', 'rent_payment')
          AND p.property_id IS NOT NULL
      ),
      ranked AS (
        SELECT
          property_id,
          MAX(activity_at) AS activity_at,
          BOOL_OR(rent_paid) AS rent_paid,
          BOOL_OR(rent_pending) AS rent_pending,
          BOOL_OR(source_type = 'property_unlock') AS has_property_unlock,
          BOOL_OR(source_type = 'saved_property') AS has_saved_property
        FROM tenant_property_candidates
        GROUP BY property_id
      )
      SELECT
        p.id AS property_id,
        p.title,
        p.full_address,
        p.city,
        p.area,
        p.latitude,
        p.longitude,
        s.state_name,
        r.activity_at,
        r.rent_paid,
        r.rent_pending,
        CASE
          WHEN r.rent_paid THEN 'rent_payment'
          WHEN r.rent_pending THEN 'rent_pending'
          WHEN r.has_property_unlock THEN 'property_unlock'
          WHEN r.has_saved_property THEN 'saved_property'
          ELSE 'property_access'
        END AS payment_type,
        (
          SELECT photo_url
          FROM property_photos
          WHERE property_id = p.id
          ORDER BY is_primary DESC, upload_order ASC, id ASC
          LIMIT 1
        ) AS primary_photo
      FROM ranked r
      JOIN properties p ON p.id = r.property_id
      LEFT JOIN states s ON p.state_id = s.id
      ORDER BY r.rent_paid DESC, r.activity_at DESC
      LIMIT $2`,
      [userId, limit]
    );

    res.json({
      success: true,
      data: locations.rows,
    });
  } catch (error) {
    req.logger.error("Tenant paid property locations error:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch paid property locations",
    });
  }
});

// =====================================================
//                LANDLORD DASHBOARD STATS
// =====================================================

router.get("/landlord/stats", authenticate, isLandlord, async (req, res) => {
  try {
    await ensureLawyerInviteDashboardSchema();
    await ensureTenancyWorkflowDashboardSchema();
    const userId = req.user.id;

    const stats = await db.query(
      `SELECT 
        (SELECT COUNT(*) FROM properties WHERE landlord_id = $1) AS total_properties,
        (SELECT COUNT(*) FROM properties WHERE landlord_id = $1 AND is_available = TRUE) AS available_properties,
        (SELECT COUNT(*) FROM properties WHERE landlord_id = $1 AND featured = TRUE) AS featured_properties,
        (SELECT COUNT(*) FROM applications a JOIN properties p ON a.property_id = p.id WHERE p.landlord_id = $1) AS total_applications,
        (SELECT COUNT(*) FROM applications a JOIN properties p ON a.property_id = p.id WHERE p.landlord_id = $1 AND a.status = 'pending') AS pending_applications,
        (
          SELECT COUNT(*)
          FROM refund_requests rr
          WHERE rr.landlord_id = $1
            AND rr.status = 'pending'
            AND (
              rr.request_category <> 'early_exit_refund'
              OR rr.feature_enabled = TRUE
            )
        ) AS pending_refunds_count,
        (
          SELECT COUNT(*)
          FROM tenancy_adjustment_requests tar
          WHERE tar.landlord_id = $1
            AND tar.request_type = 'grace_period'
            AND tar.status = 'enabled'
            AND tar.feature_enabled = TRUE
        ) AS pending_grace_period_count,
        (
          SELECT MIN(refund_due_at)
          FROM refund_requests rr
          WHERE rr.landlord_id = $1
            AND rr.request_category = 'early_exit_refund'
            AND rr.feature_enabled = TRUE
            AND rr.status IN ('pending', 'approved')
            AND rr.refund_due_at IS NOT NULL
        ) AS next_refund_due_at,
        (
          SELECT MIN(grace_ends_at)
          FROM tenancy_adjustment_requests tar
          WHERE tar.landlord_id = $1
            AND tar.request_type = 'grace_period'
            AND tar.status = 'landlord_approved'
            AND tar.grace_ends_at IS NOT NULL
        ) AS next_grace_ends_at,
        (SELECT COUNT(*) FROM messages WHERE receiver_id = $1 AND is_read = FALSE) AS unread_messages,
        (SELECT subscription_expires_at FROM users WHERE id = $1) AS subscription_expires_at,
        (SELECT SUM(amount) FROM payments WHERE user_id = $1 AND payment_type = 'landlord_listing' AND payment_status = 'completed') AS total_spent,
        (SELECT COUNT(*) FROM reviews r JOIN properties p ON r.property_id = p.id WHERE p.landlord_id = $1) AS total_reviews,
        (SELECT AVG(r.rating) FROM reviews r JOIN properties p ON r.property_id = p.id WHERE p.landlord_id = $1) AS avg_rating,
        (
          SELECT lawyer_email
          FROM lawyer_invites
          WHERE client_user_id = $1
          ORDER BY created_at DESC
          LIMIT 1
        ) AS lawyer_email,
        (CASE
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
              AND li.status = 'accepted'
          ) THEN 'accepted'
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
              AND li.status = 'pending'
              AND li.expires_at >= NOW()
          ) THEN 'pending'
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
              AND li.status = 'pending'
              AND li.expires_at < NOW()
          ) THEN 'not_accepted'
          WHEN EXISTS(
            SELECT 1
            FROM lawyer_invites li
            WHERE li.client_user_id = $1
          ) THEN 'not_accepted'
          ELSE 'not_sent'
        END) AS lawyer_invite_status,
        (
          SELECT MAX(accepted_at)
          FROM lawyer_invites
          WHERE client_user_id = $1
        ) AS lawyer_invite_accepted_at,
        (
          SELECT MAX(expires_at)
          FROM lawyer_invites
          WHERE client_user_id = $1
        ) AS lawyer_invite_expires_at`,
      [userId]
    );

    res.json({ success: true, data: stats.rows[0] });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch landlord statistics",
    });
  }
});

// =====================================================
//       MONTHLY PAYMENTS (tenant/landlord chart)
// =====================================================

// GET /api/dashboard/monthly-payments — last 12 months of the caller's own
// completed payments, zero-filled. Tenants: payments they made.
// Landlords: completed rent payments for properties they own.
// Real records only; no other user's payments are ever included.
router.get("/monthly-payments", authenticate, async (req, res) => {
  try {
    const role = String(req.user?.user_type || "").toLowerCase();
    if (role !== "tenant" && role !== "landlord") {
      return res.status(403).json({ success: false, message: "Tenant or landlord access required" });
    }
    const scope = role === "tenant"
      ? "pay.user_id = $1"
      : `pay.payment_type = 'rent_payment'
         AND EXISTS (SELECT 1 FROM properties p WHERE p.id = pay.property_id AND p.landlord_id = $1)`;
    const result = await db.query(
      `WITH months AS (
         SELECT generate_series(
           date_trunc('month', CURRENT_DATE) - INTERVAL '11 months',
           date_trunc('month', CURRENT_DATE),
           INTERVAL '1 month'
         ) AS month_start
       )
       SELECT
         to_char(m.month_start, 'Mon YYYY') AS label,
         COALESCE(SUM(pay.amount), 0) AS amount
       FROM months m
       LEFT JOIN payments pay
         ON date_trunc('month', COALESCE(pay.completed_at, pay.created_at)) = m.month_start
         AND pay.payment_status = 'completed'
         AND ${scope}
       GROUP BY m.month_start
       ORDER BY m.month_start`,
      [req.user.id]
    );
    return res.json({
      success: true,
      data: result.rows.map((r) => ({ label: r.label, amount: Number(r.amount) || 0 })),
    });
  } catch (error) {
    req.logger.error("Monthly payments error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to fetch monthly payments" });
  }
});

// =====================================================
//            TENANT RECENT ACTIVITIES
// =====================================================

router.get("/tenant/recent-activities", authenticate, isTenant, async (req, res) => {
  try {
    await ensureTenantDashboardSchema();
    const userId = req.user.id;
    const { limit = 10 } = req.query;

    const activities = await db.query(
      `(
        SELECT
          'application' AS type,
          a.id,
          a.status,
          a.created_at AS activity_date,
          p.title AS property_title,
          p.id AS property_id,
          NULL::text AS user_name
        FROM applications a
        JOIN properties p ON a.property_id = p.id
        WHERE a.tenant_id = $1
        ORDER BY a.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT 
          'unlock' AS type,
          tu.id,
          'paid' AS status,
          tu.unlocked_at AS activity_date,
          p.title AS property_title,
          p.id AS property_id,
          NULL::text AS user_name
        FROM tenant_property_unlocks tu
        JOIN properties p ON tu.property_id = p.id
        WHERE tu.tenant_id = $1
        ORDER BY tu.unlocked_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT 
          'message' AS type,
          m.id,
          CASE WHEN m.is_read THEN 'read' ELSE 'unread' END AS status,
          m.created_at AS activity_date,
          COALESCE(p.title, 'General Message') AS property_title,
          m.property_id,
          u.full_name AS user_name
        FROM messages m
        LEFT JOIN properties p ON m.property_id = p.id
        LEFT JOIN users u ON m.sender_id = u.id
        WHERE m.receiver_id = $1
        ORDER BY m.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'dispute' AS type,
          d.id,
          d.status,
          d.created_at AS activity_date,
          COALESCE(p.title, d.title) AS property_title,
          d.property_id,
          NULL::text AS user_name
        FROM disputes d
        LEFT JOIN properties p ON d.property_id = p.id
        WHERE d.opened_by = $1 OR d.against_user = $1
        ORDER BY d.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'damage_report' AS type,
          dr.id,
          dr.status,
          COALESCE(dr.published_at, dr.created_at) AS activity_date,
          COALESCE(p.title, dr.report_title) AS property_title,
          dr.property_id,
          NULL::text AS user_name
        FROM property_damage_reports dr
        LEFT JOIN properties p ON dr.property_id = p.id
        WHERE dr.created_by_user_id = $1
        ORDER BY activity_date DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'support_ticket' AS type,
          st.id,
          st.status,
          st.created_at AS activity_date,
          st.subject AS property_title,
          NULL::int AS property_id,
          NULL::text AS user_name
        FROM support_tickets st
        WHERE st.user_id = $1
        ORDER BY st.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'fumigation_booking' AS type,
          fb.id,
          fb.booking_status AS status,
          (fb.booking_date + COALESCE(fb.specific_time, '00:00:00'::time))::timestamp AS activity_date,
          p.title AS property_title,
          fb.property_id,
          NULL::text AS user_name
        FROM fumigation_cleaning_bookings fb
        JOIN properties p ON fb.property_id = p.id
        WHERE fb.tenant_id = $1
        ORDER BY activity_date DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'transport_booking' AS type,
          tb.id,
          tb.booking_status AS status,
          (tb.booking_date + tb.booking_time)::timestamp AS activity_date,
          p.title AS property_title,
          tb.property_id,
          NULL::text AS user_name
        FROM transportation_bookings tb
        JOIN properties p ON tb.property_id = p.id
        WHERE tb.tenant_id = $1
        ORDER BY activity_date DESC
        LIMIT $2
      )
      ORDER BY activity_date DESC
      LIMIT $2`,
      [userId, limit]
    );

    res.json({ success: true, data: activities.rows });
  } catch (error) {
    req.logger.error("Tenant recent activities error:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch recent activities",
    });
  }
});

// =====================================================
//           LANDLORD RECENT ACTIVITIES
// =====================================================

router.get("/landlord/recent-activities", authenticate, isLandlord, async (req, res) => {
  try {
    const userId = req.user.id;
    const { limit = 10 } = req.query;

    const activities = await db.query(
      `(
        SELECT 
          'application' AS type,
          a.id,
          a.status,
          a.created_at AS activity_date,
          p.title AS property_title,
          p.id AS property_id,
          u.full_name AS user_name
        FROM applications a
        JOIN properties p ON a.property_id = p.id
        JOIN users u ON a.tenant_id = u.id
        WHERE p.landlord_id = $1
        ORDER BY a.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT 
          'message' AS type,
          m.id,
          CASE WHEN m.is_read THEN 'read' ELSE 'unread' END AS status,
          m.created_at AS activity_date,
          COALESCE(p.title, 'General Message') AS property_title,
          m.property_id,
          u.full_name AS user_name
        FROM messages m
        LEFT JOIN properties p ON m.property_id = p.id
        JOIN users u ON m.sender_id = u.id
        WHERE m.receiver_id = $1
        ORDER BY m.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT 
          'review' AS type,
          r.id,
          r.rating::text AS status,
          r.created_at AS activity_date,
          p.title AS property_title,
          p.id AS property_id,
          u.full_name AS user_name
        FROM reviews r
        JOIN properties p ON r.property_id = p.id
        JOIN users u ON r.tenant_id = u.id
        WHERE p.landlord_id = $1
        ORDER BY r.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'dispute' AS type,
          d.id,
          d.status,
          d.created_at AS activity_date,
          COALESCE(p.title, d.title) AS property_title,
          d.property_id,
          NULL::text AS user_name
        FROM disputes d
        JOIN properties p ON d.property_id = p.id
        WHERE p.landlord_id = $1
        ORDER BY d.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'damage_report' AS type,
          dr.id,
          dr.status,
          COALESCE(dr.published_at, dr.created_at) AS activity_date,
          COALESCE(p.title, dr.report_title) AS property_title,
          dr.property_id,
          NULL::text AS user_name
        FROM property_damage_reports dr
        LEFT JOIN properties p ON dr.property_id = p.id
        WHERE dr.landlord_id = $1
        ORDER BY activity_date DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'support_ticket' AS type,
          st.id,
          st.status,
          st.created_at AS activity_date,
          st.subject AS property_title,
          NULL::int AS property_id,
          NULL::text AS user_name
        FROM support_tickets st
        WHERE st.user_id = $1
        ORDER BY st.created_at DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'fumigation_booking' AS type,
          fb.id,
          fb.booking_status AS status,
          (fb.booking_date + COALESCE(fb.specific_time, '00:00:00'::time))::timestamp AS activity_date,
          p.title AS property_title,
          fb.property_id,
          NULL::text AS user_name
        FROM fumigation_cleaning_bookings fb
        JOIN properties p ON fb.property_id = p.id
        WHERE p.landlord_id = $1
        ORDER BY activity_date DESC
        LIMIT $2
      )
      UNION ALL
      (
        SELECT
          'transport_booking' AS type,
          tb.id,
          tb.booking_status AS status,
          (tb.booking_date + tb.booking_time)::timestamp AS activity_date,
          p.title AS property_title,
          tb.property_id,
          NULL::text AS user_name
        FROM transportation_bookings tb
        JOIN properties p ON tb.property_id = p.id
        WHERE p.landlord_id = $1
        ORDER BY activity_date DESC
        LIMIT $2
      )
      ORDER BY activity_date DESC
      LIMIT $2`,
      [userId, limit]
    );

    res.json({ success: true, data: activities.rows });
  } catch (error) {
    req.logger.error("Landlord recent activities error:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch recent activities",
    });
  }
});

// =====================================================
//                ADMIN DASHBOARD STATS
// =====================================================

router.get("/admin/stats", authenticate, async (req, res) => {
  try {
    const checkAdmin = await db.query(
      "SELECT is_admin FROM users WHERE id = $1",
      [req.user.id]
    );

    if (!checkAdmin.rows[0] || !checkAdmin.rows[0].is_admin) {
      return res.status(403).json({
        success: false,
        message: "Admin access required",
      });
    }

    const stats = await db.query(`
      SELECT 
        (SELECT COUNT(*) FROM users WHERE user_type = 'tenant') AS total_tenants,
        (SELECT COUNT(*) FROM users WHERE user_type = 'landlord') AS total_landlords,
        (SELECT COUNT(*) FROM users WHERE identity_verified = TRUE) AS verified_users,
        (SELECT COUNT(*) FROM users WHERE subscription_active = TRUE) AS active_subscriptions,
        (SELECT COUNT(*) FROM properties) AS total_properties,
        (SELECT COUNT(*) FROM properties WHERE is_available = TRUE) AS available_properties,
        (SELECT COUNT(*) FROM properties WHERE is_verified = FALSE) AS pending_verification,
        (SELECT COUNT(*) FROM applications) AS total_applications,
        (SELECT COUNT(*) FROM applications WHERE status = 'pending') AS pending_applications,
        (SELECT SUM(amount) FROM payments WHERE payment_status = 'completed') AS total_revenue,
        (SELECT SUM(amount) FROM payments WHERE payment_type IN ('tenant_subscription', 'tenant_multiple_property_subscription', 'landlord_subscription') AND payment_status = 'completed') AS subscription_revenue,
        (SELECT SUM(amount) FROM payments WHERE payment_type = 'landlord_listing' AND payment_status = 'completed') AS listing_revenue,
        (SELECT COUNT(*) FROM reviews) AS total_reviews,
        (SELECT AVG(rating) FROM reviews) AS avg_rating
    `);

    res.json({ success: true, data: stats.rows[0] });
  } catch (error) {
    req.logger.error("Admin dashboard stats error:", error.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch admin statistics",
    });
  }
});


// GET /api/dashboard/recent-activity — mockup Recent Activity feed for every
// dashboard: leases, applications, maintenance, payments, users, properties.
// Explicit role -> scope mapping (security fix 2026-12-17): only national
// roles see platform-wide events; area admins see their assigned state;
// every other role (tenant, landlord, agent, marketing, lawyer, support,
// fumigation, transportation, recruitment, seo, ...) sees only its own
// records. No regex "admin-like" platform access.
const RECENT_ACTIVITY_NATIONAL = new Set([
  "super_admin", "super_financial_admin", "national_admin",
]);
const RECENT_ACTIVITY_AREA = new Set([
  "admin", "state_admin", "zonal_admin", "lga_admin",
  "financial_admin", "state_financial_admin", "zonal_financial_admin",
  "lga_financial_admin",
]);

router.get("/recent-activity", authenticate, async (req, res) => {
  try {
    const role = String(req.user?.user_type || "").toLowerCase();
    const uid = req.user.id;
    const assignedState = req.user.assigned_state || null;
    const scope = RECENT_ACTIVITY_NATIONAL.has(role)
      ? "national"
      : RECENT_ACTIVITY_AREA.has(role) && assignedState
        ? "area"
        : "own";
    // $1 is always uid; $2 (area only) is assigned_state.
    const params = scope === "area" ? [uid, assignedState] : [uid];
    const propertyArea = scope === "area"
      ? "AND EXISTS (SELECT 1 FROM states st WHERE st.id = p.state_id AND st.state_name ILIKE $2)"
      : "";
    const sources = [
      `SELECT 'lease' AS type, 'New lease signed' AS title,
              COALESCE(p.title, t.full_name, 'Tenancy agreement') AS detail,
              COALESCE(a.move_in_confirmed_at, a.created_at) AS created_at
         FROM tenancy_agreements a
         LEFT JOIN properties p ON p.id = a.property_id
         LEFT JOIN users t ON t.id = a.tenant_id
        WHERE TRUE ${scope === "own" ? "AND (a.tenant_id = $1 OR a.landlord_id = $1)" : propertyArea}
        ORDER BY COALESCE(a.move_in_confirmed_at, a.created_at) DESC LIMIT 4`,
      `SELECT 'application' AS type, 'New tenant application' AS title,
              COALESCE(u.full_name || ' · ', '') || COALESCE(p.title, 'Property') AS detail, a.created_at
         FROM applications a
         LEFT JOIN properties p ON p.id = a.property_id
         LEFT JOIN users u ON u.id = a.tenant_id
        WHERE TRUE ${scope === "own" ? "AND (a.tenant_id = $1 OR p.landlord_id = $1)" : propertyArea}
        ORDER BY a.created_at DESC LIMIT 4`,
      `SELECT 'maintenance' AS type, 'Maintenance completed' AS title,
              COALESCE(p.title, dr.report_title, 'Property report') AS detail,
              COALESCE(dr.published_at, dr.created_at) AS created_at
         FROM property_damage_reports dr
         LEFT JOIN properties p ON p.id = dr.property_id
        WHERE TRUE ${scope === "own" ? "AND (p.landlord_id = $1 OR dr.created_by_user_id = $1)" : propertyArea}
        ORDER BY COALESCE(dr.published_at, dr.created_at) DESC LIMIT 4`,
      `SELECT 'payment' AS type, 'Payment received' AS title,
              COALESCE(u.full_name || ' · ', '') || '₦' || TO_CHAR(pay.amount, 'FM999,999,999') AS detail,
              COALESCE(pay.completed_at, pay.created_at) AS created_at
         FROM payments pay
         LEFT JOIN users u ON u.id = pay.user_id
        WHERE pay.payment_status = 'completed' ${scope === "own" ? "AND pay.user_id = $1" : scope === "area" ? "AND u.assigned_state ILIKE $2" : ""}
        ORDER BY COALESCE(pay.completed_at, pay.created_at) DESC LIMIT 4`,
      ...(scope !== "own" ? [
        `SELECT 'user' AS type, 'New user registered' AS title,
                COALESCE(full_name, 'User') || ' · ' || REPLACE(COALESCE(user_type, 'user'), '_', ' ') AS detail, created_at
           FROM users WHERE deleted_at IS NULL ${scope === "area" ? "AND assigned_state ILIKE $2" : ""} ORDER BY created_at DESC LIMIT 4`,
        `SELECT 'property' AS type, 'New property listed' AS title,
                COALESCE(p.title, 'Property') AS detail, p.created_at
           FROM properties p WHERE TRUE ${propertyArea} ORDER BY p.created_at DESC LIMIT 4`,
      ] : []),
    ];
    const settled = await Promise.allSettled(sources.map((q) => db.query(q, params)));
    const data = settled
      .flatMap((r) => (r.status === "fulfilled" ? r.value.rows : []))
      .filter((r) => r.created_at)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 8);
    res.json({ success: true, data });
  } catch (error) {
    req.logger?.error("Recent activity error:", error.message);
    res.status(500).json({ success: false, message: "Failed to fetch recent activity" });
  }
});

module.exports = router;
