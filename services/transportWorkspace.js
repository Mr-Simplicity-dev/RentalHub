const db = require('../config/middleware/database');
const { ZONE_STATES, canonicalZone } = require('../config/utils/territorialZones');

const clean = text => String(text || '').trim().toLowerCase();
const stateNames = names => [...new Set(names.flatMap(name => ['fct', 'abuja', 'federal capital territory'].includes(clean(name))
  ? ['fct', 'abuja', 'federal capital territory'] : [clean(name)]).filter(Boolean))];
const forbidden = () => Object.assign(new Error('Transport workspace access is unavailable for this assignment.'), { statusCode: 403 });

function createOperationsWorkspace(service = 'transportation') {
if (!['transportation','fumigation'].includes(service)) throw Error('Unknown operations service');
const transport = service === 'transportation';
const bookingTable = transport ? 'transportation_bookings' : 'fumigation_cleaning_bookings';
const relatedType = transport ? 'transportation_booking' : 'fumigation_cleaning_booking';
const category = transport ? 'transportation' : 'fumigation_cleaning';
const label = transport ? 'Transport' : 'Fumigation and cleaning';
const handoffAt = transport ? 'transport_national_escalated_at' : 'fumigation_national_escalated_at';
const handoffNote = transport ? 'transport_national_note' : 'fumigation_national_note';
const namespace = transport ? '' : 'fumigation:';
const bookingTime = transport ? 'b.booking_time' : "COALESCE(b.specific_time, CASE b.preferred_time_slot WHEN 'morning' THEN TIME '12:00' WHEN 'afternoon' THEN TIME '17:00' ELSE TIME '21:00' END)";
const arrived = transport ? 'b.pickup_confirmed_at' : 'b.treatment_started_at';
const national = new Set(['super_admin', 'super_' + service + '_admin']);
const local = new Set(['admin', 'lga_admin', service + '_admin', 'lga_' + service + '_admin']);
const state = new Set(['state_admin', 'state_' + service + '_admin']);
const zonal = new Set(['zonal_admin', 'zonal_' + service + '_admin']);
const dedicatedRole = user => user?.user_type !== undefined && ['','lga_','state_','zonal_','super_'].some(prefix => user.user_type === prefix + service + '_admin');
function transportScope(user) {
  const role = user?.user_type;
  if (national.has(role)) return { level: 'national', states: [], city: null };
  const zone = canonicalZone(user?.assigned_zone);
  if (zonal.has(role) && zone) return { level: 'zone', states: stateNames(ZONE_STATES[zone]), city: null };
  const assigned = stateNames([user?.assigned_state]);
  if (state.has(role) && assigned.length) return { level: 'state', states: assigned, city: null };
  if (local.has(role) && assigned.length && clean(user.assigned_city)) {
    return { level: 'local', states: assigned, city: clean(user.assigned_city) };
  }
  throw forbidden();
}

const ticketsSql = `
  WITH transport_tickets AS (
    SELECT t.id, t.subject, t.description, t.status, t.priority, t.updated_at,
           t.escalation_status, t.${handoffAt} AS transport_national_escalated_at, t.${handoffNote} AS transport_national_note, t.last_escalated_at, t.sla_due_at,
           t.whatsapp_phone IS NOT NULL AS is_whatsapp,
           COALESCE((SELECT MAX(r.created_at) FROM support_ticket_replies r WHERE r.ticket_id=t.id AND NOT r.is_admin), t.created_at) AS last_customer_at,
           COALESCE(u.full_name, t.contact_name) AS customer_name,
           COALESCE(g.state_name, t.state) AS state, COALESCE(p.city, t.lga) AS lga,
           b.id AS booking_id
    FROM support_tickets t
    LEFT JOIN users u ON u.id=t.user_id
    LEFT JOIN ${bookingTable} b ON t.related_type='${relatedType}'
      AND b.id=t.related_id AND b.tenant_id=t.user_id
    LEFT JOIN properties p ON p.id=b.property_id
    LEFT JOIN states g ON g.id=p.state_id
    WHERE (t.category='${category}' OR t.related_type='${relatedType}' OR
           (t.escalation_department='${service}' AND t.escalation_status<>'none'))
      AND ($4::int IS NULL OR t.id=$4)
      AND (
        ($1::text='national' AND (t.${handoffAt} IS NOT NULL OR
          (t.escalation_department='${service}' AND t.escalation_status='action_required')))
        OR ($1::text<>'national' AND
          (LOWER(TRIM(COALESCE(g.state_name,t.state)))=ANY($2::text[]) OR LOWER(TRIM(g.state_code))=ANY($2::text[]))
          AND ($3::text IS NULL OR LOWER(TRIM(COALESCE(p.city,t.lga)))=$3))
      )
  )
`;

function scopeParams(user, ticketId = null) {
  const scope = transportScope(user);
  return [scope.level, scope.states, scope.city, ticketId];
}

async function listTickets(user, ticketId = null, dbApi = db) {
  const args = scopeParams(user, ticketId);
  const result = await dbApi.query(ticketsSql + `
    SELECT t.*, GREATEST(t.updated_at, (SELECT MAX(r.created_at) FROM support_ticket_replies r WHERE r.ticket_id=t.id)) AS activity_at
    FROM transport_tickets t ORDER BY activity_at DESC, id DESC LIMIT 100
  `, args);
  return result.rows;
}

async function getTicket(user, ticketId) {
  try { return (await listTickets(user, ticketId))[0] || null; }
  catch (error) { if (error.statusCode === 403) return null; throw error; }
}

const alertsSql = ticketsSql + `,
  scoped_bookings AS (
    SELECT b.id, b.created_at, b.updated_at, b.booking_date, ${bookingTime} AS booking_time, b.booking_status,
           b.payment_status, ${arrived} AS pickup_confirmed_at
    FROM ${bookingTable} b JOIN properties p ON p.id=b.property_id
    JOIN states g ON g.id=p.state_id
    WHERE $1 <> 'national' AND
      (LOWER(TRIM(g.state_name))=ANY($2::text[]) OR LOWER(TRIM(g.state_code))=ANY($2::text[]))
      AND ($3::text IS NULL OR LOWER(TRIM(p.city))=$3)
      AND (b.created_at > NOW() - INTERVAL '90 days' OR b.booking_date >= CURRENT_DATE - 90)
  ), events AS (
    SELECT '${namespace}booking:'||id AS key, 'New ${label.toLowerCase()} booking' AS title, id AS booking_id, NULL::int AS ticket_id, created_at AS at
      FROM scoped_bookings WHERE $1='local'
    UNION ALL
    SELECT '${namespace}cancelled:'||id, '${label} booking cancelled', id, NULL, updated_at FROM scoped_bookings WHERE booking_status='cancelled'
    UNION ALL
    SELECT '${namespace}pickup:'||id||':'||booking_date||':'||booking_time, '${transport ? "Pickup is overdue" : "Fumigation or cleaning visit is overdue"}', id, NULL,
      ((booking_date+booking_time) AT TIME ZONE 'Africa/Lagos') + INTERVAL '30 minutes'
      FROM scoped_bookings WHERE payment_status='completed' AND booking_status IN ('confirmed','scheduled') AND pickup_confirmed_at IS NULL
      AND ((booking_date+booking_time) AT TIME ZONE 'Africa/Lagos') < NOW() - INTERVAL '30 minutes'
    UNION ALL
    SELECT '${namespace}ticket:'||id||':'||EXTRACT(EPOCH FROM COALESCE(transport_national_escalated_at,last_escalated_at,sla_due_at,updated_at)),
      '${label} case needs national attention', booking_id, id, COALESCE(transport_national_escalated_at,last_escalated_at,sla_due_at,updated_at)
      FROM transport_tickets WHERE $1='national' AND status NOT IN ('resolved','closed')
    UNION ALL
    SELECT '${namespace}support:'||id||':'||EXTRACT(EPOCH FROM last_customer_at), '${label} customer message', booking_id, id, last_customer_at
      FROM transport_tickets WHERE $1='local' AND status NOT IN ('resolved','closed')
  )
`;

async function listAlerts(user, key = null, dbApi = db) {
  const args = [...scopeParams(user), user.id];
  if (key !== null) {
    const result = await dbApi.query(alertsSql + `
      INSERT INTO transport_workspace_reads (user_id, event_key)
      SELECT $5, key FROM events WHERE key=$6
      ON CONFLICT (user_id,event_key) DO NOTHING RETURNING event_key
    `, [...args, key]);
    return result.rows;
  }
  const { rows } = await dbApi.query(alertsSql + `
    SELECT e.*, r.event_key IS NOT NULL AS is_read,
      COUNT(*) FILTER (WHERE r.event_key IS NULL) OVER ()::int AS unread
    FROM events e LEFT JOIN transport_workspace_reads r ON r.user_id=$5 AND r.event_key=e.key
    ORDER BY (r.event_key IS NOT NULL), e.at DESC, e.key LIMIT 100
  `, args);
  return { alerts: rows, unread: rows[0]?.unread || 0 };
}

async function escalate(user, ticketId, note, dbApi = db) {
  const scope = transportScope(user);
  if (scope.level === 'national') throw forbidden();
  const { rows } = await dbApi.query(ticketsSql + `
    UPDATE support_tickets SET ${handoffAt}=NOW(), ${handoffNote}=$5,
      updated_at=NOW()
    WHERE id IN (SELECT id FROM transport_tickets WHERE transport_national_escalated_at IS NULL AND status NOT IN ('resolved','closed'))
    RETURNING id
  `, [...scopeParams(user, ticketId), note]);
  return rows[0] || null;
}

async function booking(user, id) {
  const { level, states, city } = transportScope(user);
  const details = transport ? 'b.pickup_address, b.destination_address' : 'b.booking_reference, p.full_address AS service_address';
  const { rows } = await db.query(`SELECT b.id, b.booking_status, u.full_name AS tenant_name, b.booking_date, ${details}
    FROM ${bookingTable} b JOIN properties p ON p.id=b.property_id JOIN states g ON g.id=p.state_id
    JOIN users u ON u.id=b.tenant_id WHERE b.id=$1 AND ($2::text='national' OR
      ((LOWER(TRIM(g.state_name))=ANY($3::text[]) OR LOWER(TRIM(g.state_code))=ANY($3::text[]))
      AND ($4::text IS NULL OR LOWER(TRIM(p.city))=$4)))`, [id, level, states, city]);
  return rows[0] || null;
}

return { transportScope, dedicatedRole, listAlerts, listTickets, getTicket, escalate, booking };
}

module.exports = { ...createOperationsWorkspace(), fumigation: createOperationsWorkspace('fumigation') };
