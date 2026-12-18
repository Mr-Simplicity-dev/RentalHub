const MAX_PEOPLE = 5;
const INVITATION_TTL_MS = 45_000;
const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
const primary = call => [Number(call.caller?.id), Number(call.receiver?.id)];
const members = call => [...primary(call), ...(call.conference?.guests || []).map(person => Number(person.id))];
const getRole = person => person.user_type || person.role || 'participant';

async function change(db, id, action) {
  if (!validId(id)) throw Error('Select a valid call.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const row = (await client.query("SELECT room_state FROM call_sessions WHERE id=$1 AND status='accepted' FOR UPDATE", [id])).rows[0];
    const call = row?.room_state;
    if (!call) throw Error('This call is no longer active.');
    call.conference ??= { ready: [], guests: [], invites: [] };
    call.conference.invites = call.conference.invites.filter(invite => invite.expiresAt > Date.now());
    const result = await action(call, call.conference);
    await client.query(`UPDATE call_sessions SET room_state=jsonb_set(room_state,'{conference}',$2::jsonb) WHERE id=$1`,
      [id, JSON.stringify(call.conference)]);
    await client.query('COMMIT');
    return { call, result };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

const host = call => Number(call.hostUserId || call.caller?.id);
// A conference guest is owned by ONE device, like the caller/receiver:
// the device that accepted the invitation. `deviceId` claims it;
// `allowDeviceReclaim` (set by the socket layer only when the previous
// device is offline) lets a reconnecting device take over. A second
// live device of the same account can neither join nor signal.
const claimGuestDevice = (room, personId, deviceId, allowDeviceReclaim) => {
  const guest = room.guests.find(entry => entry.id === Number(personId));
  if (!guest || !deviceId) return;
  if (guest.deviceId && guest.deviceId !== deviceId && !allowDeviceReclaim) {
    throw Error('This call is active on another device.');
  }
  guest.deviceId = deviceId;
};

const ready = (db, id, person, deviceId, allowDeviceReclaim = false) => change(db, id, (call, room) => {
  if (!members(call).includes(Number(person.id))) throw Error('You are not in this call.');
  claimGuestDevice(room, person.id, deviceId, allowDeviceReclaim);
  if (!room.ready.includes(Number(person.id))) room.ready.push(Number(person.id));
});

const invite = (db, id, actor, target) => change(db, id, (call, room) => {
  if (host(call) !== Number(actor.id)) throw Error('Only the call host can invite someone.');
  if (!primary(call).every(userId => room.ready.includes(userId))) {
    throw Error('Everyone already on the call needs an updated app or refreshed web page before adding anyone.');
  }
  if (members(call).includes(Number(target.id)) || room.invites.some(entry => entry.id === Number(target.id))) {
    throw Error('This person is already in the call or has been invited.');
  }
  if (members(call).length + room.invites.length >= MAX_PEOPLE) throw Error('This call is full.');
  const entry = { id: Number(target.id), expiresAt: Date.now() + INVITATION_TTL_MS, invitedBy: Number(actor.id) };
  room.invites.push(entry);
  return entry;
});

const respond = (db, id, person, accept, deviceId) => change(db, id, async (call, room) => {
  const entry = room.invites.find(item => item.id === Number(person.id));
  if (!entry || entry.invitedBy !== host(call)) throw Error('This invitation has expired.');
  room.invites = room.invites.filter(item => item !== entry);
  if (accept) {
    const current = await db.query(`SELECT 1 FROM users WHERE id=$1 AND is_active IS TRUE AND deleted_at IS NULL
      AND account_suspended_at IS NULL AND NULLIF(account_suspended_reason,'') IS NULL`, [person.id]);
    if (!current.rowCount) throw Error('You are no longer eligible to join.');
    room.guests.push({ id: Number(person.id), name: person.full_name || 'Participant', role: getRole(person), status: 'connecting', ...(deviceId ? { deviceId } : {}) });
  }
});

const leave = (db, id, actor, targetId) => change(db, id, (call, room) => {
  if (host(call) !== Number(actor.id) && Number(actor.id) !== Number(targetId)) throw Error('You cannot remove this participant.');
  if (!room.guests.some(person => person.id === Number(targetId))) throw Error('This person is no longer in the call.');
  room.guests = room.guests.filter(person => person.id !== Number(targetId));
  room.ready = room.ready.filter(person => person !== Number(targetId));
});

const state = call => {
  const guests = call.conference?.guests || [];
  const original = [call.caller, call.receiver].map(person => ({
    id: Number(person.id), name: person.full_name || person.name || 'Participant', role: getRole(person), status: 'connected',
  }));
  const active = call.conference?.ready || [];
  return { callId: call.id, originalIds: primary(call), people: [...original,
    ...guests.map(({ deviceId, ...person }) => ({ ...person, status: active.includes(person.id) ? 'joined' : 'connecting' }))], ready: active };
};

const canRelay = (call, from, to) => {
  const room = call?.conference;
  const source = Number(from);
  const target = Number(to);
  return Boolean(call?.status === 'accepted' && source !== target && room?.ready.includes(source)
    && room.ready.includes(target) && members(call).includes(source) && members(call).includes(target)
    && !(primary(call).includes(source) && primary(call).includes(target)));
};

const pendingInvitation = (call, recipientId, now = Date.now()) =>
  call?.status === 'accepted' ? (call.conference?.invites || []).find(entry =>
    entry.id === Number(recipientId) && entry.expiresAt > now && entry.invitedBy === host(call)) : undefined;

async function findPending(db, recipientId) {
  const id = Number(recipientId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const { rows } = await db.query(
    "SELECT room_state FROM call_sessions WHERE status='accepted' AND room_state @> $1::jsonb",
    [JSON.stringify({ conference: { invites: [{ id }] } })]
  );
  const current = rows.flatMap(({ room_state }) => {
    const entry = pendingInvitation(room_state && { ...room_state, status: 'accepted' }, id);
    return entry ? [{ call: room_state, entry }] : [];
  }).sort((first, second) => second.entry.expiresAt - first.entry.expiresAt);
  return current[0] || null;
}

module.exports = { ready, invite, respond, leave, state, canRelay, members, findPending, claimGuestDevice };
