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

module.exports = { getOperationsAnalytics, getRoster, setRosterMember };
