const { getCallerPolicy, canUserInitiateDirectCall, getCallIdentity } = require('./callDirectoryService');

const SUPPORT_TARGET_ROLES = ['tenant', 'landlord', 'agent', 'marketing_agent'];
const canHostParticipantPicker = actor => getCallerPolicy(actor).scopeType === 'national';
const hostId = call => Number(call?.hostUserId || call?.caller?.id || 0);
const existingIds = call => [...new Set([call.caller?.id, call.receiver?.id,
  ...(call.participants || []).map(person => person.id ?? person.userId),
  ...(call.conference?.guests || []).map(person => person.id),
  ...(call.conference?.invites || []).filter(person => person.expiresAt > Date.now()).map(person => person.id),
].map(Number).filter(Boolean))];
const publicCandidate = row => ({ id: Number(row.id), name: row.full_name, role: getCallIdentity(row).role_label });

async function allowedTarget({ db, actor, call, target, propertyAccess, caseAccess }) {
  if (!target || !target.is_active || target.deleted_at || target.account_suspended_at
      || target.account_suspended_reason || Number(actor.id) === Number(target.id)) return false;
  if (call.disputeId) {
    try { await caseAccess(actor.id, target.id, call.disputeId); return true; }
    catch (error) {
      if ([400, 403, 404, 409].includes(error.statusCode || error.status)) return false;
      throw error;
    }
  }
  if (!canHostParticipantPicker(actor) || !(await canUserInitiateDirectCall(actor, target, db)).allowed) return false;
  if (!call.propertyId) return true;
  return (await propertyAccess({ propertyId: call.propertyId, userId: target.id, targetUserId: target.id })).allowed;
}

async function listParticipants({ db, actor, call, search, propertyAccess, caseAccess }) {
  if (call?.status !== 'accepted' || hostId(call) !== Number(actor.id) || !canHostParticipantPicker(actor)) {
    return { allowed: false, people: [] };
  }
  const excluded = existingIds(call);
  if (excluded.length >= 5) return { allowed: true, people: [], full: true };
  const q = typeof search === 'string' ? search.trim().slice(0, 80) : '';
  const policy = getCallerPolicy(actor);
  const roles = policy.canCallAnyone || call.disputeId ? null : [...new Set([
    ...policy.bossRoles, ...policy.subordinateRoles,
    ...(policy.role === 'super_support_admin' ? SUPPORT_TARGET_ROLES : [])
  ])];
  const result = await db.query(
    `SELECT id, full_name, user_type, is_active, assigned_state, assigned_city, assigned_lga, assigned_zone
     FROM users
     WHERE is_active IS TRUE AND deleted_at IS NULL AND account_suspended_at IS NULL
       AND NULLIF(account_suspended_reason, '') IS NULL AND NULLIF(btrim(full_name), '') IS NOT NULL
       AND NOT (id = ANY($1::integer[])) AND ($2::text[] IS NULL OR user_type = ANY($2::text[]))
       AND strpos(lower(full_name), lower($3)) > 0
     ORDER BY (lower(full_name) LIKE lower($3) || '%') DESC, lower(full_name), id LIMIT 60`,
    [excluded, roles, q]
  );
  const people = [];
  for (const target of result.rows) {
    if (await allowedTarget({ db, actor, call, target, propertyAccess, caseAccess })) people.push(publicCandidate(target));
    if (people.length === 20) break;
  }
  return { allowed: true, people };
}

module.exports = { allowedTarget, canHostParticipantPicker, listParticipants };
