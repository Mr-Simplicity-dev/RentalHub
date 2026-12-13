const db = require('../config/middleware/database');

async function getOperationsAnalytics(range, database = db) {
  const { rows } = await database.query(`
    WITH frames AS (
      SELECT date_trunc('day', NOW() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos' AS today,
             date_trunc('week', NOW() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos' AS week,
             date_trunc('month', NOW() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos' AS month
    ), window_start AS (
      SELECT *, CASE $1 WHEN 'today' THEN today WHEN 'week' THEN week WHEN 'month' THEN month END AS selected FROM frames
    ), bookings AS (
      SELECT 'transport' AS service, created_at::timestamptz AS requested, booking_status,
             completed_at::timestamptz AS completed FROM transportation_bookings
      UNION ALL
      SELECT c.category_type, b.created_at::timestamptz, b.booking_status, b.completed_at::timestamptz
      FROM fumigation_cleaning_bookings b JOIN fumigation_cleaning_services s ON s.id=b.service_id
      JOIN fumigation_cleaning_categories c ON c.id=s.category_id
    ), service_stats AS (
      SELECT kinds.service, COUNT(b.requested) FILTER (WHERE requested>=today AND requested<=NOW())::int AS today,
        COUNT(b.requested) FILTER (WHERE requested>=week AND requested<=NOW())::int AS week,
        COUNT(b.requested) FILTER (WHERE requested>=month AND requested<=NOW())::int AS month,
        COUNT(*) FILTER (WHERE booking_status='completed' AND (selected IS NULL OR completed>=selected AND completed<=NOW()))::int AS completed,
        COUNT(*) FILTER (WHERE booking_status='completed' AND completed IS NULL)::int AS completed_date_unknown
      FROM (VALUES ('transport'),('fumigation'),('cleaning')) AS kinds(service)
      CROSS JOIN window_start LEFT JOIN bookings b ON b.service=kinds.service GROUP BY kinds.service
    ), workforce AS (
      SELECT (SELECT COUNT(*)::int FROM transportation_driver_profiles p JOIN users u ON u.id=p.user_id WHERE u.deleted_at IS NULL) AS drivers,
        (SELECT COUNT(*)::int FROM transportation_driver_profiles p JOIN users u ON u.id=p.user_id
           WHERE p.is_available AND u.is_active AND u.deleted_at IS NULL AND u.account_suspended_at IS NULL) AS available_drivers,
        (SELECT COUNT(*)::int FROM fumigation_team_profiles p JOIN users u ON u.id=p.user_id WHERE u.deleted_at IS NULL) AS fumigation_teams,
        (SELECT COUNT(*)::int FROM fumigator_roster p JOIN users u ON u.id=p.user_id WHERE u.deleted_at IS NULL) AS fumigators
    ), move_ins AS (
      SELECT COUNT(*)::int AS confirmed, COUNT(DISTINCT a.tenant_id)::int AS tenants, COUNT(DISTINCT a.landlord_id)::int AS landlords
      FROM tenancy_agreements a CROSS JOIN window_start
      WHERE a.move_in_confirmed_at IS NOT NULL AND (selected IS NULL OR a.move_in_confirmed_at>=selected AND a.move_in_confirmed_at<=NOW())
    ), suspensions AS (
      SELECT r.role,
        (SELECT COUNT(*)::int FROM users u WHERE u.user_type=r.role AND u.deleted_at IS NULL
          AND u.is_active=FALSE AND u.account_suspended_at IS NOT NULL AND u.suspension_category='policy_violation') AS current_violations,
        (SELECT COUNT(DISTINCT h.user_id)::int FROM account_suspension_history h WHERE h.user_type=r.role AND h.category='policy_violation'
          AND (selected IS NULL OR h.suspended_at::timestamptz>=selected AND h.suspended_at::timestamptz<=NOW())) AS period_violations,
        (SELECT COUNT(DISTINCT h.user_id)::int FROM account_suspension_history h WHERE h.user_type=r.role AND h.category IS NULL
          AND (selected IS NULL OR h.suspended_at::timestamptz>=selected AND h.suspended_at::timestamptz<=NOW())) AS unclassified
      FROM (VALUES ('tenant'),('landlord')) AS r(role) CROSS JOIN window_start
    )
    SELECT (SELECT jsonb_object_agg(service,to_jsonb(ss)-'service') FROM service_stats ss) AS services,
      (SELECT to_jsonb(workforce) FROM workforce) AS workforce,
      (SELECT to_jsonb(move_ins) FROM move_ins) AS move_ins,
      (SELECT jsonb_object_agg(role,to_jsonb(s)-'role') FROM suspensions s) AS suspensions
  `, [range]);
  return rows[0];
}

async function getClientServiceAnalytics(range, database = db) {
  const { rows } = await database.query(`
    WITH frame AS (SELECT CASE WHEN $1 IN ('today','week','month') THEN
      date_trunc(CASE $1 WHEN 'today' THEN 'day' ELSE $1 END, NOW() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos' END AS since),
    grace AS (
      SELECT COUNT(*) FILTER (WHERE since IS NULL OR r.requested_at::timestamptz>=since)::int AS requests,
        COUNT(DISTINCT tenant_id) FILTER (WHERE since IS NULL OR r.requested_at::timestamptz>=since)::int AS applicants,
        COUNT(*) FILTER (WHERE r.grace_ends_at IS NOT NULL AND (since IS NULL OR r.landlord_reviewed_at::timestamptz>=since))::int AS granted,
        COUNT(*) FILTER (WHERE r.status='pending_admin_review')::int AS awaiting_admin,
        COUNT(*) FILTER (WHERE r.status='enabled')::int AS awaiting_landlord
      FROM tenancy_adjustment_requests r CROSS JOIN frame WHERE r.request_type='grace_period'
    ), state_moves AS (
      SELECT COUNT(*) FILTER (WHERE since IS NULL OR requested_at::timestamptz>=since)::int AS requests,
        COUNT(DISTINCT user_id) FILTER (WHERE since IS NULL OR requested_at::timestamptz>=since)::int AS applicants,
        COUNT(*) FILTER (WHERE status='approved' AND (since IS NULL OR reviewed_at::timestamptz>=since))::int AS approved,
        COUNT(*) FILTER (WHERE status='approved' AND migration_applied_at IS NOT NULL AND (since IS NULL OR migration_applied_at::timestamptz>=since))::int AS applied,
        COUNT(*) FILTER (WHERE status='pending')::int AS pending
      FROM role_state_migration_requests CROSS JOIN frame
    ), platform AS (
      SELECT COUNT(*)::int AS registered,
        COUNT(*) FILTER (WHERE is_active)::int AS active,
        COUNT(*) FILTER (WHERE source_type='application')::int AS approved_applicants,
        COUNT(*) FILTER (WHERE source_type='manual')::int AS manual
      FROM platform_lawyers
    ), lawyer_requests AS (
      SELECT COUNT(*)::int AS requests, COUNT(DISTINCT client_user_id)::int AS applicants,
        COUNT(*) FILTER (WHERE assigned_lawyer_id IS NOT NULL)::int AS assigned_requests,
        COUNT(DISTINCT client_user_id) FILTER (WHERE assigned_lawyer_id IS NOT NULL)::int AS assigned_clients
      FROM legal_support_requests CROSS JOIN frame WHERE since IS NULL OR created_at::timestamptz>=since
    ), coverage AS (
      SELECT COUNT(DISTINCT p.user_id)::int AS paid_clients,
        COUNT(DISTINCT p.user_id) FILTER (WHERE EXISTS (
          SELECT 1 FROM legal_authorizations a JOIN users u ON u.id=a.lawyer_user_id
          WHERE a.client_user_id=p.user_id AND a.property_id IS NULL AND a.status='active'
          AND a.granted_by=a.lawyer_user_id AND u.deleted_at IS NULL AND u.is_active=TRUE
        ))::int AS assigned_clients
      FROM payments p CROSS JOIN frame WHERE p.payment_type='lawyer_access_fee' AND p.payment_status='completed'
        AND (since IS NULL OR COALESCE(p.completed_at,p.created_at)::timestamptz>=since)
    )
    SELECT (SELECT to_jsonb(grace) FROM grace) AS grace,
      (SELECT to_jsonb(state_moves) FROM state_moves) AS state_moves,
      (SELECT to_jsonb(platform) FROM platform) AS platform,
      (SELECT to_jsonb(lawyer_requests) FROM lawyer_requests) AS lawyer_requests,
      (SELECT to_jsonb(coverage) FROM coverage) AS coverage
  `,[range]);
  return rows[0];
}

const OVERDUE_HOURS = { grace: 48, migration: 72, lawyer: 24 };
const OVERDUE_PAGE_SIZE = 25;

async function getOverdueServiceRequests(group, page, database = db) {
  const queueQueries = {
    grace: `
      SELECT r.id::text AS id, r.tenant_id AS user_id, r.requested_at::timestamptz AS started_at,
        CASE WHEN r.status='enabled' THEN COALESCE(r.enabled_at,r.requested_at) ELSE r.requested_at END::timestamptz AS stage_started_at,
        CASE WHEN r.status='enabled' THEN 'Awaiting landlord' ELSE 'Awaiting admin' END AS stage,
        NULL::text AS from_state, NULL::text AS to_state
      FROM tenancy_adjustment_requests r
      WHERE r.request_type='grace_period' AND r.status IN ('pending_admin_review','enabled')`,
    migration: `
      SELECT r.id::text, r.user_id, r.requested_at::timestamptz, r.requested_at::timestamptz,
        CASE WHEN r.outgoing_status='pending' AND r.incoming_status='pending' THEN 'Awaiting both state teams'
          WHEN r.outgoing_status='pending' THEN 'Awaiting current state'
          WHEN r.incoming_status='pending' THEN 'Awaiting destination state'
          ELSE 'Awaiting final review' END,
        r.from_state, r.to_state
      FROM role_state_migration_requests r WHERE r.status='pending'`,
    lawyer: `
      SELECT 'request-'||r.id, r.client_user_id, r.created_at::timestamptz, r.created_at::timestamptz,
        'Awaiting lawyer assignment', NULL::text, NULL::text
      FROM legal_support_requests r WHERE r.status='pending' AND r.assigned_lawyer_id IS NULL
      UNION ALL
      SELECT 'transfer-'||t.id, t.client_user_id, t.created_at, t.created_at,
        CASE WHEN t.from_lawyer_id IS NULL THEN 'Awaiting first assignment approval' ELSE 'Awaiting transfer approval' END,
        NULL::text, t.client_state
      FROM platform_lawyer_transfer_requests t WHERE t.status='pending'
      UNION ALL
      SELECT 'coverage-'||p.user_id, p.user_id, MIN(COALESCE(p.completed_at,p.created_at))::timestamptz,
        MIN(COALESCE(p.completed_at,p.created_at))::timestamptz, 'Paid, awaiting lawyer assignment', NULL::text, NULL::text
      FROM payments p WHERE p.payment_type='lawyer_access_fee' AND p.payment_status='completed'
        AND NOT EXISTS (SELECT 1 FROM legal_authorizations a JOIN users lawyer ON lawyer.id=a.lawyer_user_id
          WHERE a.client_user_id=p.user_id AND a.property_id IS NULL AND a.status='active'
            AND a.granted_by=a.lawyer_user_id AND lawyer.is_active AND lawyer.deleted_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM platform_lawyer_transfer_requests t WHERE t.client_user_id=p.user_id AND t.status='pending')
      GROUP BY p.user_id`,
  };
  const sql = queueQueries[group];
  const overdueHours = OVERDUE_HOURS[group];
  if (!Number.isInteger(overdueHours) || !Number.isSafeInteger(page) || page < 1) {
    throw Object.assign(new Error('Choose a valid overdue queue and page.'), { statusCode: 400 });
  }
  const { rows } = await database.query(`
    WITH requests(id,user_id,started_at,stage_started_at,stage,from_state,to_state) AS (${sql}),
    overdue AS (
      SELECT r.id, r.user_id, u.full_name, r.stage, r.from_state, r.to_state,
        FLOOR(EXTRACT(EPOCH FROM (NOW()-r.started_at))/60)::int AS waited_minutes
      FROM requests r JOIN users u ON u.id=r.user_id
      WHERE u.deleted_at IS NULL AND r.stage_started_at <= NOW()-make_interval(hours=>$1)
    ), page_rows AS (
      SELECT * FROM overdue ORDER BY waited_minutes DESC,id LIMIT $2 OFFSET $3
    )
    SELECT (SELECT COUNT(*)::int FROM overdue) AS total,
      COALESCE((SELECT json_agg(page_rows ORDER BY waited_minutes DESC,id) FROM page_rows),'[]'::json) AS requests
  `, [overdueHours, OVERDUE_PAGE_SIZE, (page-1)*OVERDUE_PAGE_SIZE]);
  return { ...rows[0], overdue_hours: overdueHours, page, page_size: OVERDUE_PAGE_SIZE };
}

async function getRoster() {
  const [members, teams] = await Promise.all([
    db.query(`SELECT r.user_id, u.full_name, r.team_id, COALESCE(t.company_name, lead.full_name) AS team_name
      FROM fumigator_roster r JOIN users u ON u.id=r.user_id JOIN fumigation_team_profiles t ON t.id=r.team_id
      JOIN users lead ON lead.id=t.user_id WHERE u.deleted_at IS NULL ORDER BY u.full_name LIMIT 250`),
    db.query(`SELECT t.id, COALESCE(t.company_name,u.full_name) AS name FROM fumigation_team_profiles t
      JOIN users u ON u.id=t.user_id WHERE u.deleted_at IS NULL ORDER BY name LIMIT 250`),
  ]);
  return { members: members.rows, teams: teams.rows };
}

async function setRosterMember(userId, teamId, actorId) {
  const { rows } = await db.query(`INSERT INTO fumigator_roster (user_id,team_id,recorded_by)
    SELECT u.id,t.id,$3 FROM users u CROSS JOIN fumigation_team_profiles t
    WHERE u.id=$1 AND t.id=$2 AND u.is_active AND u.deleted_at IS NULL AND u.account_suspended_at IS NULL
    ON CONFLICT(user_id) DO UPDATE SET team_id=EXCLUDED.team_id, recorded_by=EXCLUDED.recorded_by, recorded_at=NOW()
    RETURNING user_id`, [userId,teamId,actorId]);
  return rows[0];
}

module.exports = { getOverdueServiceRequests, getOperationsAnalytics, getClientServiceAnalytics, getRoster, setRosterMember };
