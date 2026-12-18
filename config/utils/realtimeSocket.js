const logger = require('./logger');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../middleware/database');
const { logAction } = require('./auditLogger');
const { getSocketAuthToken } = require('./authCookies');
const { getSessionTokenIdentity } = require('./sessionToken');
const { zoneForState } = require('./territorialZones');
const { canUserInitiateDirectCall, canSupportCall, getCallIdentity } = require('../../services/callDirectoryService');
const {
  verifyGuestAccessToken,
  canUseLegacyGuestEmailAccess,
} = require('./guestSupportAccess');

const participantPicker = require('../../services/callParticipantPicker');
const conference = require('../../services/callConference');
const CALL_TYPES = new Set(['audio', 'video', 'virtual_tour']);
const CALL_RING_TIMEOUT_MS = Number(process.env.CALL_RING_TIMEOUT_MS || 45000);
const SUPPORT_ADMIN_ROLES = new Set([
  'super_admin',
  'super_support_admin',
  'state_support_admin',
  'lga_support_admin',
]);

const SUPPORT_AGENT_ROLES = new Set([
  'super_support_admin',
  'state_support_admin',
  'lga_support_admin',
  'zonal_admin',
]);

const onlineUsers = new Map();
const socketUsers = new Map();
const activeCalls = new Map();
const multiPartyCallRooms = new Map();
const guestSocketAuthFailures = new Map();
const supportAvailability = new Map();
let callHistorySchemaReady = false;
let callRoomEventSchemaReady = false;
const MULTI_PARTY_CALL_LIMIT = 5;
const CALL_ROOM_ACTIONS = new Set(['created', 'accepted', 'join', 'leave', 'add_participant', 'remove_participant', 'host_transfer']);

const GUEST_SOCKET_AUTH_WINDOW_MS = Number(process.env.GUEST_SOCKET_AUTH_WINDOW_MS || 15 * 60 * 1000);
const GUEST_SOCKET_AUTH_MAX = Number(process.env.GUEST_SOCKET_AUTH_MAX || 30);

const getGuestSocketAddress = (socket) =>
  String(socket.handshake?.address || socket.conn?.remoteAddress || 'unknown');

const isGuestSocketAuthRateLimited = (socket) => {
  const key = getGuestSocketAddress(socket);
  const attempt = guestSocketAuthFailures.get(key);
  if (!attempt) return false;
  if (attempt.resetAt <= Date.now()) {
    guestSocketAuthFailures.delete(key);
    return false;
  }
  return attempt.count >= GUEST_SOCKET_AUTH_MAX;
};

const recordGuestSocketAuthFailure = (socket) => {
  const key = getGuestSocketAddress(socket);
  const now = Date.now();
  const attempt = guestSocketAuthFailures.get(key);

  if (!attempt || attempt.resetAt <= now) {
    guestSocketAuthFailures.set(key, { count: 1, resetAt: now + GUEST_SOCKET_AUTH_WINDOW_MS });
    return;
  }

  attempt.count += 1;
  guestSocketAuthFailures.set(key, attempt);
};

const guestSocketAuthCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, attempt] of guestSocketAuthFailures) {
    if (attempt.resetAt <= now) guestSocketAuthFailures.delete(key);
  }
}, Math.min(GUEST_SOCKET_AUTH_WINDOW_MS, 60 * 1000));
if (typeof guestSocketAuthCleanup.unref === 'function') guestSocketAuthCleanup.unref();

// --- Call hardening: rate limits, signal caps, busy guard, scoped presence,
// disconnect grace. Limits are generous for real clients (ICE trickle bursts,
// ICE restarts) and only stop invite/signaling floods.
const envInt = (name, fallback, min, max) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
};
const CALL_RATE_LIMITS = {
  invitePerMinute: envInt('CALL_INVITE_PER_MINUTE', 10, 1, 600),
  invitePairPerMinute: envInt('CALL_INVITE_PAIR_PER_MINUTE', 5, 1, 600),
  controlPerMinute: envInt('CALL_CONTROL_PER_MINUTE', 60, 1, 6000),
  signalPerMinute: envInt('CALL_SIGNAL_PER_MINUTE', 120, 1, 6000),
  icePerMinute: envInt('CALL_ICE_PER_MINUTE', 300, 1, 60000),
  presenceCheckPerMinute: envInt('PRESENCE_CHECK_PER_MINUTE', 60, 1, 6000),
};
const CALL_DISCONNECT_GRACE_MS = envInt('CALL_DISCONNECT_GRACE_MS', 30000, 5000, 120000);
const MAX_SDP_LENGTH = 65536;
const MAX_ICE_CANDIDATE_LENGTH = 4096;
const MAX_PRESENCE_CHECK_IDS = 100;
const MAX_PRESENCE_WATCHED = 200;
const PRESENCE_WATCH_TTL_MS = 10 * 60 * 1000;

const callRateBuckets = new Map();
const consumeCallRateLimit = (key, limit, windowMs = 60000, now = Date.now()) => {
  const bucketKey = String(key);
  let bucket = callRateBuckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    callRateBuckets.set(bucketKey, bucket);
  }
  bucket.count += 1;
  return bucket.count <= limit
    ? { allowed: true, retryAfterMs: 0 }
    : { allowed: false, retryAfterMs: Math.max(0, bucket.resetAt - now) };
};
const rateLimitError = (retryAfterMs) => {
  const error = new Error('Too many call requests. Please wait a moment and try again.');
  error.code = 'RATE_LIMITED';
  error.retryAfterMs = retryAfterMs;
  return error;
};
const checkCallRate = (key, limit) => {
  const result = consumeCallRateLimit(key, limit);
  if (!result.allowed) throw rateLimitError(result.retryAfterMs);
};

// Relay only the fields a peer connection needs, with the same caps the
// conference path already used; extra client fields are dropped.
const sanitizeSignalDescription = (description, expectedType) => {
  if (!description || typeof description !== 'object') return null;
  if (expectedType && description.type !== expectedType) return null;
  if (!['offer', 'answer'].includes(description.type)) return null;
  if (typeof description.sdp !== 'string' || !description.sdp.length
    || description.sdp.length > MAX_SDP_LENGTH) return null;
  return { type: description.type, sdp: description.sdp };
};
const sanitizeIceCandidate = (candidate) => {
  if (!candidate || typeof candidate !== 'object') return null;
  if (typeof candidate.candidate !== 'string'
    || candidate.candidate.length > MAX_ICE_CANDIDATE_LENGTH) return null;
  const sdpMid = candidate.sdpMid == null ? null : String(candidate.sdpMid).slice(0, 64);
  const sdpMLineIndex = candidate.sdpMLineIndex == null ? null : Number(candidate.sdpMLineIndex);
  if (sdpMLineIndex !== null
    && (!Number.isInteger(sdpMLineIndex) || sdpMLineIndex < 0 || sdpMLineIndex > 64)) return null;
  const clean = { candidate: candidate.candidate, sdpMid, sdpMLineIndex };
  if (typeof candidate.usernameFragment === 'string' && candidate.usernameFragment.length <= 256) {
    clean.usernameFragment = candidate.usernameFragment;
  }
  return clean;
};

// Busy = ringing/accepted as caller or receiver, or invited/joined as a
// conference guest. Pending invite reservations close the race between two
// invites that both pass their checks before either call is stored.
const pendingCallUsers = new Set();
const reserveCallUsers = (userIds) => {
  const ids = [...new Set(userIds.map((id) => String(id)))];
  if (ids.some((id) => pendingCallUsers.has(id))) return false;
  ids.forEach((id) => pendingCallUsers.add(id));
  return true;
};
const releaseCallUsers = (userIds) => {
  userIds.forEach((id) => pendingCallUsers.delete(String(id)));
};
const isUserInCall = (call, userId) => {
  if (!call || !['ringing', 'accepted'].includes(call.status)) return false;
  const id = Number(userId);
  if (Number(call.caller?.id) === id || Number(call.receiver?.id) === id) return true;
  const guests = call.conference?.guests || [];
  const invites = call.conference?.invites || [];
  return guests.some((person) => Number(person.id) === id)
    || invites.some((entry) => Number(entry.id) === id && entry.expiresAt > Date.now());
};
const findBusyCall = (calls, userId, excludeCallId = null) => {
  for (const call of calls || []) {
    if (excludeCallId && String(call.id) === String(excludeCallId)) continue;
    if (isUserInCall(call, userId)) return call;
  }
  return null;
};
const busyError = (message) => {
  const error = new Error(message);
  error.code = 'BUSY';
  return error;
};

// Scoped presence: a user only receives online/offline updates for people
// they explicitly checked (presence:check), never the whole online list.
const presenceWatching = new Map(); // watcherId -> Map(watchedId -> expiresAt)
const presenceWatchedBy = new Map(); // watchedId -> Set(watcherId)
const watchPresence = (watcherId, watchedIds, now = Date.now()) => {
  const watcher = String(watcherId);
  let watching = presenceWatching.get(watcher) || new Map();
  for (const rawId of watchedIds || []) {
    const watched = String(Number(rawId));
    if (!Number(rawId) || watched === watcher) continue;
    if (!watching.has(watched) && watching.size >= MAX_PRESENCE_WATCHED) {
      const oldest = watching.keys().next().value;
      watching.delete(oldest);
      presenceWatchedBy.get(oldest)?.delete(watcher);
    }
    watching.set(watched, now + PRESENCE_WATCH_TTL_MS);
    if (!presenceWatchedBy.has(watched)) presenceWatchedBy.set(watched, new Set());
    presenceWatchedBy.get(watched).add(watcher);
  }
  presenceWatching.set(watcher, watching);
  return watching.size;
};
const presenceWatchersFor = (userId) =>
  Array.from(presenceWatchedBy.get(String(userId)) || []);
const clearPresenceWatcher = (watcherId) => {
  const watcher = String(watcherId);
  for (const watched of presenceWatching.get(watcher)?.keys() || []) {
    presenceWatchedBy.get(watched)?.delete(watcher);
  }
  presenceWatching.delete(watcher);
};

const deviceSockets = new Map(); // `${userId}:${deviceId}` -> Set(socketId)
const deviceKey = (userId, deviceId) => `${userId}:${deviceId}`;
const isDeviceOnline = (userId, deviceId) =>
  (deviceSockets.get(deviceKey(userId, deviceId))?.size || 0) > 0;

const disconnectGrace = new Map(); // `${callId}:${userId}` -> entry
const clearDisconnectGrace = (callId, userId = null) => {
  for (const [key, entry] of disconnectGrace) {
    if (String(entry.callId) !== String(callId)) continue;
    if (userId !== null && Number(entry.userId) !== Number(userId)) continue;
    clearTimeout(entry.timer);
    disconnectGrace.delete(key);
  }
};

const hardeningCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of callRateBuckets) {
    if (bucket.resetAt <= now) callRateBuckets.delete(key);
  }
  for (const [watcher, watching] of presenceWatching) {
    for (const [watched, expiresAt] of watching) {
      if (expiresAt <= now) {
        watching.delete(watched);
        presenceWatchedBy.get(watched)?.delete(watcher);
      }
    }
    if (!watching.size) presenceWatching.delete(watcher);
  }
}, 60 * 1000);
if (typeof hardeningCleanup.unref === 'function') hardeningCleanup.unref();

const toUserRoom = (userId) => `user:${userId}`;
// Multi-device: every socket carries a stable deviceId (handshake auth, sent by
// web/APK/iOS; legacy clients without one fall back to their socket id, which
// still gives them a single-device claim for that connection).
const sanitizeDeviceId = (value) => {
  const id = String(value || '').trim().slice(0, 128);
  return /^[A-Za-z0-9._:-]+$/.test(id) ? id : null;
};
const socketDeviceId = (socket) => socket.data?.deviceId || socket.id;
const toDeviceRoom = (userId, deviceId) => `user:${userId}:device:${deviceId}`;
// The device that may handle media/signaling for a participant: the initiating
// device for the caller, the answering device for the receiver (null until answered).
const ownerDeviceFor = (call, userId) => {
  if (!call) return null;
  if (Number(call.caller?.id) === Number(userId)) return call.callerDeviceId || null;
  if (Number(call.receiver?.id) === Number(userId)) return call.answeredByDeviceId || call.receiverDeviceId || null;
  // Conference guest: the device that accepted the invitation owns the
  // guest seat; other devices of that account stay passive.
  const guest = (call.conference?.guests || []).find(person => Number(person.id) === Number(userId));
  return guest?.deviceId || null;
};
// True when this socket is the owning device for its user on this call.
// Calls created before device claims existed have no owner recorded: allow
// (legacy behaviour) rather than breaking an in-flight call.
const isOwnerSocket = (call, socket) => {
  const owner = ownerDeviceFor(call, socket.user?.id);
  if (!owner) return true;
  return owner === socketDeviceId(socket);
};
const computeDurationSeconds = (answeredAt, endedAt) => {
  const start = Date.parse(answeredAt || '');
  const end = Date.parse(endedAt || '');
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / 1000);
};
const buildCallRecord = (call, status, endedAt) => ({
  callId: call.id,
  status,
  callType: call.callType,
  propertyId: call.propertyId || null,
  callerId: call.caller?.id || null,
  receiverId: call.receiver?.id || null,
  caller: call.caller,
  receiver: call.receiver,
  requestedAt: call.createdAt || null,
  createdAt: call.createdAt || null,
  answeredAt: call.acceptedAt || call.answeredAt || null,
  startedAt: call.acceptedAt || call.answeredAt || null,
  endedAt: endedAt || call.endedAt || null,
  durationSeconds: call.durationSeconds ?? computeDurationSeconds(call.acceptedAt || call.answeredAt, endedAt || call.endedAt),
});
// Persisted record is broadcast to every device of both users so call history
// is identical on web, APK and iOS without a refetch.
const emitCallRecordUpdated = (io, call, status, endedAt) => {
  const record = buildCallRecord(call, status, endedAt);
  for (const id of new Set([call.caller?.id, call.receiver?.id].filter(Boolean))) {
    io.to(toUserRoom(id)).emit('call:record-updated', record);
  }
  return record;
};

const emitToCallPeer = (io, call, fromUserId, eventName, payload = {}) => {
  const peerId = Number(call.caller?.id) === Number(fromUserId) ? call.receiver?.id : call.caller?.id;
  if (peerId) {
    const owner = ownerDeviceFor(call, peerId);
    io.to(owner ? toDeviceRoom(peerId, owner) : toUserRoom(peerId))
      .emit(eventName, { callId: call.id, userId: Number(fromUserId), ...payload });
  }
  for (const guest of call.conference?.guests || []) {
    if (Number(guest.id) !== Number(fromUserId)) {
      io.to(guest.deviceId ? toDeviceRoom(guest.id, guest.deviceId) : toUserRoom(guest.id))
        .emit(eventName, { callId: call.id, userId: Number(fromUserId), ...payload });
    }
  }
};

// Accepted call whose owning device vanished: give it a grace window to
// reconnect (clients already auto-reconnect and can ICE-restart with a fresh
// offer, which the signal handlers accept while status stays 'accepted').
// Only when the window expires with the device still gone is the call ended,
// so a dropped connection no longer leaves a zombie 'accepted' call forever.
const scheduleDisconnectGrace = (io, bridge, call, userId, deviceId) => {
  const key = `${call.id}:${userId}`;
  if (disconnectGrace.has(key)) return;
  const expiresAt = Date.now() + CALL_DISCONNECT_GRACE_MS;
  const timer = setTimeout(async () => {
    disconnectGrace.delete(key);
    const current = activeCalls.get(call.id);
    if (!current || current.status !== 'accepted') return;
    if (isDeviceOnline(userId, deviceId)) return;
    try {
      const stored = await bridge.load(call.id);
      if (stored && stored.status !== 'accepted') return;
    } catch { return; }
    clearCallTimer(current);
    clearDisconnectGrace(current.id);
    current.status = 'ended';
    activeCalls.delete(current.id);
    multiPartyCallRooms.delete(String(current.id));
    const endedAt = new Date().toISOString();
    current.endedAt = endedAt;
    current.durationSeconds = computeDurationSeconds(current.acceptedAt || current.answeredAt, endedAt);
    for (const person of [...(current.conference?.guests || []), ...(current.conference?.invites || [])]) {
      io.to(toUserRoom(person.id)).emit('call:ended', { callId: current.id, reason: 'peer_disconnected' });
    }
    await recordCallSession(current, 'ended', {
      endedAt, startedAt: current.acceptedAt || null, durationSeconds: current.durationSeconds,
    });
    emitCallEvent(io, current, 'call:ended', {
      endedAt, acceptedAt: current.acceptedAt || null,
      durationSeconds: current.durationSeconds, reason: 'peer_disconnected',
    });
    emitCallRecordUpdated(io, current, 'ended', endedAt);
  }, CALL_DISCONNECT_GRACE_MS);
  if (typeof timer.unref === 'function') timer.unref();
  disconnectGrace.set(key, { timer, callId: call.id, userId: Number(userId), deviceId, expiresAt });
  emitToCallPeer(io, call, userId, 'call:peer-disconnected', {
    graceMs: CALL_DISCONNECT_GRACE_MS, expiresAt,
  });
};

// Conference guest whose owning device vanished: same reconnect grace as
// the original pair, then the guest seat is released (tile/slot freed,
// mesh peers told via conference state) instead of leaving a zombie
// participant in the room forever. The call itself continues.
const scheduleGuestDisconnectGrace = (io, call, userId, deviceId) => {
  const key = `${call.id}:${userId}`;
  if (disconnectGrace.has(key)) return;
  const expiresAt = Date.now() + CALL_DISCONNECT_GRACE_MS;
  const timer = setTimeout(async () => {
    disconnectGrace.delete(key);
    const current = activeCalls.get(call.id);
    if (!current || current.status !== 'accepted') return;
    if (deviceId ? isDeviceOnline(userId, deviceId) : isUserOnline(userId)) return;
    const guest = (current.conference?.guests || []).find(person => Number(person.id) === Number(userId));
    if (!guest || (deviceId && guest.deviceId && guest.deviceId !== deviceId)) return;
    try {
      const { call: updated } = await conference.leave(db, current.id, { id: Number(userId) }, Number(userId));
      const latest = activeCalls.get(current.id);
      if (latest) activeCalls.set(current.id, { ...latest, conference: updated.conference });
      const payload = conference.state(updated);
      for (const person of payload.people) io.to(toUserRoom(person.id)).emit('call:conference:state', payload);
      io.to(toUserRoom(userId)).emit('call:ended', { callId: current.id, reason: 'peer_disconnected' });
    } catch { /* already removed/ended */ }
  }, CALL_DISCONNECT_GRACE_MS);
  if (typeof timer.unref === 'function') timer.unref();
  disconnectGrace.set(key, { timer, callId: call.id, userId: Number(userId), deviceId, expiresAt, guest: true });
  for (const person of conference.members(call)) {
    if (Number(person) !== Number(userId)) {
      io.to(toUserRoom(person)).emit('call:peer-disconnected', {
        callId: call.id, userId: Number(userId), graceMs: CALL_DISCONNECT_GRACE_MS, expiresAt,
      });
    }
  }
};

const getPublicUser = (user) => ({
  id: user.id,
  full_name: user.full_name,
  user_type: user.user_type,
});

const getCallParticipant = (user, recipient) => ({
  ...getPublicUser(user),
  ...getCallIdentity(user, recipient),
});

const addOnlineSocket = (socket) => {
  const userId = String(socket.user.id);
  const sockets = onlineUsers.get(userId) || new Set();
  const wasOffline = sockets.size === 0;

  sockets.add(socket.id);
  onlineUsers.set(userId, sockets);
  socketUsers.set(socket.id, socket.user);
  const key = deviceKey(userId, socketDeviceId(socket));
  const deviceSet = deviceSockets.get(key) || new Set();
  deviceSet.add(socket.id);
  deviceSockets.set(key, deviceSet);

  return wasOffline;
};

const removeOnlineSocket = (socket) => {
  const userId = String(socket.user?.id || '');
  if (!userId) return false;

  const sockets = onlineUsers.get(userId);
  if (!sockets) return false;

  sockets.delete(socket.id);
  socketUsers.delete(socket.id);
  const key = deviceKey(userId, socketDeviceId(socket));
  const deviceSet = deviceSockets.get(key);
  if (deviceSet) {
    deviceSet.delete(socket.id);
    if (!deviceSet.size) deviceSockets.delete(key);
  }

  if (sockets.size === 0) {
    onlineUsers.delete(userId);
    return true;
  }

  onlineUsers.set(userId, sockets);
  return false;
};

const isUserOnline = (userId) => onlineUsers.has(String(userId));


const fetchSocketUser = async (token, sessionId) => {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  if(decoded.sid)await require('../../services/webAuthSessions').getService().validateAccess(decoded,sessionId);
  const { userId, tokenVersion } = getSessionTokenIdentity(decoded);

  const result = await db.query(
    `SELECT id, full_name, email, user_type, passport_photo_url, deleted_at, is_active, token_version,
            assigned_state, assigned_city, assigned_lga, assigned_zone, assisted_registration
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [userId]
  );

  const user = result.rows[0];

  if (!user || user.deleted_at || user.is_active === false) {
    throw new Error('User is not active');
  }

  const dbVersion = Number(user.token_version || 1);
  if (tokenVersion !== dbVersion) {
    throw new Error('Session expired. Please log in again.');
  }

  if(user.assisted_registration){const payment=await db.query('SELECT status FROM assisted_registrations WHERE user_id=$1',[user.id]);if(payment.rows[0]?.status!=='paid')throw new Error('Registration payment required');}
  return user;
};

const normalizeRoomParticipants = (participants = []) => {
  const deduped = [];
  const seen = new Set();

  for (const participant of Array.isArray(participants) ? participants : []) {
    const id = Number(participant?.id ?? participant?.userId ?? 0);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    deduped.push({
      id,
      name: participant?.name || participant?.full_name || participant?.displayName || 'Support participant',
      role: participant?.role || participant?.status || 'participant',
      status: participant?.status || 'connected',
    });
  }

  return deduped.slice(0, MULTI_PARTY_CALL_LIMIT);
};

const addParticipantToRoom = (participants = [], nextParticipant = {}) => {
  const normalized = normalizeRoomParticipants(participants);
  const nextId = Number(nextParticipant?.id ?? nextParticipant?.userId ?? 0);

  if (!nextId) {
    return {
      added: false,
      participants: normalized,
      message: 'A valid user must be selected to add to the call.',
    };
  }

  const existing = normalized.find((participant) => Number(participant.id) === Number(nextId));
  if (existing) {
    existing.name = nextParticipant?.name || nextParticipant?.full_name || existing.name || 'Support participant';
    existing.role = nextParticipant?.role || nextParticipant?.status || existing.role || 'participant';
    existing.status = nextParticipant?.status || 'connected';
    return {
      added: false,
      participants: normalized,
      message: 'This participant is already in the call room.',
    };
  }

  if (normalized.length >= MULTI_PARTY_CALL_LIMIT) {
    return {
      added: false,
      participants: normalized,
      message: 'This call room is full. Maximum 5 participants allowed.',
    };
  }

  normalized.push({
    id: nextId,
    name: nextParticipant?.name || nextParticipant?.full_name || nextParticipant?.displayName || 'Support participant',
    role: nextParticipant?.role || nextParticipant?.status || 'participant',
    status: nextParticipant?.status || 'connected',
  });

  return {
    added: true,
    participants: normalized.slice(0, MULTI_PARTY_CALL_LIMIT),
    message: 'Participant added to the call room.',
  };
};

const removeParticipantFromRoom = (participants = [], targetUserId = 0) => {
  const normalized = normalizeRoomParticipants(participants);
  const targetId = Number(targetUserId || 0);

  if (!targetId) {
    return {
      removed: false,
      participants: normalized,
      message: 'A valid participant must be selected to remove.',
    };
  }

  const filtered = normalized.filter((participant) => Number(participant.id) !== Number(targetId));
  if (filtered.length === normalized.length) {
    return {
      removed: false,
      participants: normalized,
      message: 'That participant is not in this call room.',
    };
  }

  return {
    removed: true,
    participants: filtered.slice(0, MULTI_PARTY_CALL_LIMIT),
    message: 'Participant removed from the call room.',
  };
};

const transferCallHost = (participants = [], currentHostUserId = 0, nextHostUserId = 0) => {
  const normalized = normalizeRoomParticipants(participants);
  const currentHostId = Number(currentHostUserId || 0);
  const nextHostId = Number(nextHostUserId || 0);

  if (!currentHostId) {
    return {
      transferred: false,
      participants: normalized,
      message: 'There is no active host to transfer from.',
    };
  }

  if (!nextHostId) {
    return {
      transferred: false,
      participants: normalized,
      message: 'Select a valid participant to become the new host.',
    };
  }

  if (currentHostId === nextHostId) {
    return {
      transferred: false,
      participants: normalized,
      message: 'This participant is already the active host.',
    };
  }

  const currentExists = normalized.some((participant) => Number(participant.id) === currentHostId);
  const nextExists = normalized.some((participant) => Number(participant.id) === nextHostId);

  if (!currentExists || !nextExists) {
    return {
      transferred: false,
      participants: normalized,
      message: 'The selected host transfer target is not in this room.',
    };
  }

  const updated = normalized.map((participant) => {
    const participantId = Number(participant.id);
    if (participantId === currentHostId) {
      return { ...participant, role: 'participant', status: participant.status || 'connected' };
    }
    if (participantId === nextHostId) {
      return { ...participant, role: 'host', status: participant.status || 'connected' };
    }
    return participant;
  });

  return {
    transferred: true,
    participants: updated,
    message: 'Host transferred to the selected participant.',
  };
};

const ensureCallRoom = (call) => {
  if (!call) return null;
  const callId = String(call.id);
  const room = multiPartyCallRooms.get(callId) || {
    callId,
    participants: [],
    createdAt: call.createdAt || new Date().toISOString(),
  };

  const baseParticipants = normalizeRoomParticipants(call.participants || [
    { id: call.caller?.id, name: call.caller?.full_name || call.caller?.name || 'Caller', role: 'caller', status: 'connected' },
    { id: call.receiver?.id, name: call.receiver?.full_name || call.receiver?.name || 'Receiver', role: 'receiver', status: 'connected' },
  ]);

  const mergedParticipants = normalizeRoomParticipants([
    ...baseParticipants,
    ...room.participants,
  ]);

  room.participants = mergedParticipants;
  call.participants = mergedParticipants.map((participant) => ({
    ...participant,
    userId: participant.id,
  }));
  multiPartyCallRooms.set(callId, room);
  return room;
};

const emitCallRoomUpdate = (io, call, extra = {}) => {
  const room = ensureCallRoom(call);
  const payload = {
    callId: call.id,
    callType: call.callType,
    propertyId: call.propertyId,
    disputeId:call.disputeId||null,
    protectionPropertyId:call.protectionPropertyId||null,
    propertyTitle: call.propertyTitle,
    status: call.status,
    participants: room?.participants || [],
    ...extra,
  };

  for (const participant of payload.participants || []) {
    io.to(toUserRoom(participant.id)).emit('call:room:updated', payload);
  }
};

const emitCallEvent = (io, call, eventName, payload = {}) => {
  if (call.status !== 'ringing') void require('../../services/callSoundService').notifyStopped(call).catch(() => logger.warn('Call notification dismissal could not be sent'));
  const room = ensureCallRoom(call);
  const message = {
    callId: call.id,
    callType: call.callType,
    propertyId: call.propertyId,
    ...(call.disputeId?{disputeId:call.disputeId,protectionPropertyId:call.protectionPropertyId}:{}),
    propertyTitle: call.propertyTitle,
    status: call.status,
    caller: call.caller,
    receiver: call.receiver,
    participants: room?.participants || [],
    createdAt: call.createdAt,
    ...payload,
  };

  if (call.caller?.id) io.to(toUserRoom(call.caller.id)).emit(eventName, message);
  if (call.receiver?.id) io.to(toUserRoom(call.receiver.id)).emit(eventName, message);
  for (const participant of room?.participants || []) {
    if (Number(participant.id) !== Number(call.caller?.id) && Number(participant.id) !== Number(call.receiver?.id)) {
      io.to(toUserRoom(participant.id)).emit(eventName, message);
    }
  }
};

const clearCallTimer = (call) => {
  if (call?.timeoutId) {
    clearTimeout(call.timeoutId);
  }
};

const isCallParticipant = (call, userId) =>
  Number(call?.caller?.id) === Number(userId) ||
  Number(call?.receiver?.id) === Number(userId);

const validateCallRoomParticipantAccess = async ({ propertyId, userId, targetUserId }) => {
  const normalizedPropertyId = Number(propertyId || 0);
  const normalizedUserId = Number(userId || 0);
  const normalizedTargetUserId = Number(targetUserId || 0);

  if (!normalizedPropertyId || !normalizedUserId || !normalizedTargetUserId) {
    return { allowed: true, message: null };
  }

  try {
    const propertyResult = await db.query(
      `SELECT landlord_id, title FROM properties WHERE id = $1 LIMIT 1`,
      [normalizedPropertyId]
    );
    const property = propertyResult.rows[0];

    if (!property) {
      return {
        allowed: false,
        message: 'This property is no longer available for a call.',
      };
    }

    const propertyTitle = String(property.title || '').trim().slice(0, 200);
    if (
      Number(property.landlord_id) === normalizedUserId ||
      Number(property.landlord_id) === normalizedTargetUserId
    ) {
      return { allowed: true, message: null, propertyTitle };
    }

    const applicationResult = await db.query(
      `SELECT 1 FROM applications
       WHERE property_id = $1
         AND tenant_id IN ($2, $3)
         AND status IN ('pending', 'approved', 'active', 'accepted')
       LIMIT 1`,
      [normalizedPropertyId, normalizedUserId, normalizedTargetUserId]
    );

    if (applicationResult.rows.length) {
      return { allowed: true, message: null, propertyTitle };
    }

    const agreementResult = await db.query(
      `SELECT 1 FROM tenancy_agreements
       WHERE property_id = $1
         AND (
           landlord_id IN ($2, $3)
           OR tenant_id IN ($2, $3)
           OR agent_id IN ($2, $3)
         )
         AND status IN (
           'DRAFT',
           'PENDING_LANDLORD_REVIEW',
           'PENDING_LANDLORD_SIGNATURE',
           'PENDING_TENANT_REVIEW',
           'PENDING_TENANT_SIGNATURE',
           'PARTIALLY_EXECUTED',
           'FULLY_EXECUTED'
         )
       LIMIT 1`,
      [normalizedPropertyId, normalizedUserId, normalizedTargetUserId]
    );

    if (agreementResult.rows.length) {
      return { allowed: true, message: null, propertyTitle };
    }

    return {
      allowed: false,
      message: 'This call is only available to the landlord, tenant, or agent linked to this property.',
    };
  } catch (error) {
    return {
      allowed: false,
      message: 'This call relationship could not be verified. Please try again.',
    };
  }
};

const getOtherParticipantId = (call, userId) => {
  if (Number(call?.caller?.id) === Number(userId)) {
    return call.receiver.id;
  }

  if (Number(call?.receiver?.id) === Number(userId)) {
    return call.caller.id;
  }

  return null;
};

const buildSignalPayload = (call, userId, payload = {}) => ({
  callId: call.id,
  callType: call.callType,
  propertyId: call.propertyId,
    ...(call.disputeId?{disputeId:call.disputeId,protectionPropertyId:call.protectionPropertyId}:{}),
  propertyTitle: call.propertyTitle,
  caller: call.caller,
  receiver: call.receiver,
  fromUserId: userId,
  ...payload,
});

const conferenceRoom = id => 'conference:' + toUserRoom(id);

function conferenceInvitationPayload(call, entry, target) {
  const host = [call.caller, call.receiver, ...(call.conference?.guests || [])]
    .find(person => Number(person?.id) === entry.invitedBy);
  return {
    callId: call.id, callType: call.callType, status: 'ringing',
    caller: { id: entry.invitedBy, full_name: host?.full_name || host?.name || 'Amana RentalHub host',
      user_type: host?.user_type || host?.role },
    receiver: getPublicUser(target), roomInvite: true, expiresAt: entry.expiresAt,
  };
}

const ensureCallHistorySchema = async () => {
  if (callHistorySchemaReady) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS call_sessions (
      id UUID PRIMARY KEY,
      caller_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      receiver_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
      call_type VARCHAR(30) NOT NULL CHECK (call_type IN ('audio', 'video', 'virtual_tour')),
      status VARCHAR(30) NOT NULL CHECK (status IN ('ringing', 'accepted', 'rejected', 'missed', 'ended', 'failed')),
      is_support_call BOOLEAN NOT NULL DEFAULT FALSE,
      support_tier VARCHAR(30),
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_call_sessions_caller_id ON call_sessions(caller_id);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_receiver_id ON call_sessions(receiver_id);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_property_id ON call_sessions(property_id);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_call_type ON call_sessions(call_type);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_status ON call_sessions(status);
    CREATE INDEX IF NOT EXISTS idx_call_sessions_requested_at ON call_sessions(requested_at DESC);
    ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ;
    ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS duration_seconds INTEGER;
    ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS caller_device_id VARCHAR(128);
    ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS answered_by_device_id VARCHAR(128);
    ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS answered_by_socket_id VARCHAR(128);
  `);

  callHistorySchemaReady = true;
};

const buildCallRoomEvent = ({ callId, action, actorUserId, targetUserId, metadata = {} }) => {
  const normalizedAction = String(action || '').trim().toLowerCase();
  if (!callId || !CALL_ROOM_ACTIONS.has(normalizedAction)) {
    return null;
  }

  return {
    callId: String(callId),
    action: normalizedAction,
    actorUserId: Number(actorUserId) || null,
    targetUserId: Number(targetUserId) || null,
    metadata: metadata && typeof metadata === 'object' ? metadata : {},
    createdAt: new Date().toISOString(),
  };
};

const ensureCallRoomEventSchema = async () => {
  if (callRoomEventSchemaReady) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS call_room_events (
      id UUID PRIMARY KEY,
      call_id UUID NOT NULL,
      action VARCHAR(40) NOT NULL CHECK (action IN ('created', 'accepted', 'join', 'leave', 'add_participant', 'remove_participant', 'host_transfer')),
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_call_room_events_call_id ON call_room_events(call_id);
    CREATE INDEX IF NOT EXISTS idx_call_room_events_actor_user_id ON call_room_events(actor_user_id);
    CREATE INDEX IF NOT EXISTS idx_call_room_events_created_at ON call_room_events(created_at DESC);
  `);

  callRoomEventSchemaReady = true;
};

const recordCallRoomEvent = async ({ callId, action, actorUserId, targetUserId, metadata = {} }) => {
  try {
    const event = buildCallRoomEvent({ callId, action, actorUserId, targetUserId, metadata });
    if (!event) return;

    await ensureCallRoomEventSchema();
    await db.query(
      `INSERT INTO call_room_events (
         id,
         call_id,
         action,
         actor_user_id,
         target_user_id,
         metadata,
         created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        event.callId,
        event.action,
        event.actorUserId,
        event.targetUserId,
        JSON.stringify(event.metadata || {}),
        event.createdAt,
      ]
    );
    const call=activeCalls.get(callId);if(call)await require('../../services/callStateBridge').getBridge().save(call);
  } catch (error) {
    logger.error('Call room event audit failed:', error.message);
  }
};

const recordCallSession = async (call, status, timestamps = {}) => {
  try {
    await ensureCallHistorySchema();
    if (['accepted', 'rejected'].includes(status)) {
      // Atomic claim: only the first device to move the session out of
      // 'ringing' wins; every other device of that account loses the race here.
      const changed = await db.query("UPDATE call_sessions SET status=$2, started_at=COALESCE($3,started_at), answered_at=COALESCE($3,answered_at), ended_at=COALESCE($4,ended_at), duration_seconds=COALESCE($6,duration_seconds), caller_device_id=COALESCE($7,caller_device_id), answered_by_device_id=COALESCE($8,answered_by_device_id), answered_by_socket_id=COALESCE($9,answered_by_socket_id), updated_at=NOW(), room_state=$5 WHERE id=$1 AND status='ringing' RETURNING id", [call.id, status, timestamps.startedAt || null, timestamps.endedAt || null, JSON.stringify(require('../../services/callStateBridge').serialize(call)), timestamps.durationSeconds ?? null, call.callerDeviceId || null, call.answeredByDeviceId || null, call.answeredBySocketId || null]);
      if (!changed.rows.length) return false;
      await db.query("SELECT pg_notify('rentalhub_call_state',$1)", [call.id]);
      return true;
    }
    await db.query(
      `INSERT INTO call_sessions (
         id,
         caller_id,
         receiver_id,
         property_id,
         call_type,
         status,
         is_support_call,
         support_tier,
         requested_at,
         started_at,
         ended_at,dispute_id,protection_property_id,answered_at,duration_seconds,caller_device_id,answered_by_device_id,answered_by_socket_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         started_at = COALESCE(EXCLUDED.started_at, call_sessions.started_at),
         answered_at = COALESCE(EXCLUDED.answered_at, call_sessions.answered_at),
         ended_at = COALESCE(EXCLUDED.ended_at, call_sessions.ended_at),
         duration_seconds = COALESCE(EXCLUDED.duration_seconds, call_sessions.duration_seconds),
         caller_device_id = COALESCE(EXCLUDED.caller_device_id, call_sessions.caller_device_id),
         answered_by_device_id = COALESCE(EXCLUDED.answered_by_device_id, call_sessions.answered_by_device_id),
         answered_by_socket_id = COALESCE(EXCLUDED.answered_by_socket_id, call_sessions.answered_by_socket_id),
         updated_at = NOW()`,
      [
        call.id,
        call.caller?.id || null,
        call.receiver?.id || null,
        call.propertyId || null,
        call.callType,
        status,
        call.isSupport === true,
        call.supportTier || null,
        call.createdAt || new Date().toISOString(),
        timestamps.startedAt || call.acceptedAt || null,
        timestamps.endedAt || null,
        call.disputeId||null,
        call.protectionPropertyId||null,
        call.acceptedAt || call.answeredAt || null,
        timestamps.durationSeconds ?? call.durationSeconds ?? null,
        call.callerDeviceId || null,
        call.answeredByDeviceId || null,
        call.answeredBySocketId || null,
      ]
    );
    await require('../../services/callStateBridge').getBridge().save(call);
  } catch (error) {
    logger.error('Call session history failed:', error.message);
    if (['accepted', 'rejected'].includes(status)) return false;
    if(call.disputeId)throw error;
  }
};

const notifyMissedCall = async (io, call, endedAt) => {
  try {
    const receiverId = Number(call?.receiver?.id);
    if (!Number.isFinite(receiverId) || receiverId <= 0) return;
    const callerName = call?.caller?.full_name || call?.caller?.name || 'Team member';
    const callLabel = call?.isSupport ? 'support voice call' : (call?.callType === 'video' ? 'video call' : 'voice call');
    const title = 'Missed Call';
    const message = `You missed a ${callLabel} from ${callerName}.`;
    const inserted = await db.query(
      `INSERT INTO notifications (user_id, title, message, type, related_id, related_type)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, title, message, type, created_at`,
      [receiverId, title, message, 'missed_call', null, 'call_session']
    );
    const notif = inserted.rows?.[0];
    if (notif) void require('./notificationDelivery').deliverNotification({ ...notif, user_id: receiverId });
    if (io && notif) {
      io.to(toUserRoom(receiverId)).emit('notification:new', {
        ...notif,
        callId: call.id,
        caller: call.caller,
        endedAt,
      });
    }
  } catch (error) {
    logger.warn?.('Missed call notification skipped:', error?.message || error);
  }
};

const logVirtualTourAudit = async (call, action, actorId) => {
  if (call.callType !== 'virtual_tour') return;

  await logAction({
    actorId,
    action,
    targetType: 'property',
    targetId: call.propertyId || null,
  });
};

const normLocation = (value) => String(value || '').trim().toLowerCase();

const resolveCallerLocation = async (userId) => {
  const result = await db.query(
    `SELECT s.state_name, u.preferred_lga_name
     FROM users u
     LEFT JOIN states s ON s.id = u.preferred_state_id
     WHERE u.id = $1
     LIMIT 1`,
    [userId]
  );
  const state = String(result.rows[0]?.state_name || '').trim();
  const lga = String(result.rows[0]?.preferred_lga_name || '').trim();
  return { state, lga, zone: state ? zoneForState(state) : null };
};

const resolveSupportChain = async (callerLoc) => {
  const chain = [];

  if (callerLoc.state && callerLoc.lga) {
    const lgaResult = await db.query(
      `SELECT id FROM users
       WHERE user_type = 'lga_support_admin'
         AND LOWER(TRIM(COALESCE(assigned_state, ''))) = $1
         AND LOWER(TRIM(COALESCE(NULLIF(assigned_city, ''), assigned_lga, ''))) = $2
         AND deleted_at IS NULL AND COALESCE(is_active, TRUE) = TRUE
       ORDER BY id ASC`,
      [normLocation(callerLoc.state), normLocation(callerLoc.lga)]
    );
    chain.push({ name: 'lga', userIds: lgaResult.rows.map((row) => row.id) });
  }

  if (callerLoc.state) {
    const stateResult = await db.query(
      `SELECT id FROM users
       WHERE user_type = 'state_support_admin'
         AND LOWER(TRIM(COALESCE(assigned_state, ''))) = $1
         AND deleted_at IS NULL AND COALESCE(is_active, TRUE) = TRUE
       ORDER BY id ASC`,
      [normLocation(callerLoc.state)]
    );
    chain.push({ name: 'state', userIds: stateResult.rows.map((row) => row.id) });
  }

  if (callerLoc.zone) {
    const zonalResult = await db.query(
      `SELECT id FROM users
       WHERE user_type = 'zonal_admin'
         AND LOWER(TRIM(COALESCE(assigned_zone, ''))) = $1
         AND deleted_at IS NULL AND COALESCE(is_active, TRUE) = TRUE
       ORDER BY id ASC`,
      [normLocation(callerLoc.zone)]
    );
    chain.push({ name: 'zonal', userIds: zonalResult.rows.map((row) => row.id) });
  }

  const nationalResult = await db.query(
    `SELECT id FROM users
     WHERE user_type = 'super_support_admin'
       AND deleted_at IS NULL AND COALESCE(is_active, TRUE) = TRUE
     ORDER BY id ASC`
  );
  chain.push({ name: 'national', userIds: nationalResult.rows.map((row) => row.id) });

  return chain;
};

const findAvailableSupportAgent = async (callerLoc) => {
  const chain = await resolveSupportChain(callerLoc);
  for (const tier of chain) {
    for (const userId of tier.userIds) {
      if (supportAvailability.get(String(userId)) === true
        && !pendingCallUsers.has(String(userId))
        && !findBusyCall(activeCalls.values(), userId)) {
        return { tier: tier.name, userId };
      }
    }
  }
  return null;
};

const configureRealtimeSocket = (io) => {
  const bridge=require('../../services/callStateBridge').configure({db,logger,emit:require('./realtimeEmitter').emitToUser,onUpdate:state=>{const old=activeCalls.get(state.id);if(['ringing','accepted'].includes(state.status)){activeCalls.set(state.id,{...state,timeoutId:old?.timeoutId});multiPartyCallRooms.delete(state.id);}else{if(old)clearCallTimer(old);clearDisconnectGrace(state.id);activeCalls.delete(state.id);multiPartyCallRooms.delete(state.id);}}});
  if(process.env.NODE_ENV==='production')void bridge.start();
  io.use(async (socket, next) => {
    try {
      const token = getSocketAuthToken(socket);

      if (!token) {
        return next(new Error('Authentication token required'));
      }

      socket.user = await fetchSocketUser(token,socket.handshake?.auth?.sessionId);
      socket.data.callConference = socket.handshake?.auth?.callConference === 1;
      socket.data.deviceId = sanitizeDeviceId(socket.handshake?.auth?.deviceId) || socket.id;
      return next();
    } catch (error) {
      return next(new Error(error.message || 'Socket authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    socket.use(async(packet,next)=>{const [event,payload]=packet;if(payload?.callId&&String(event).startsWith('call:')){try{const loaded=await bridge.load(payload.callId);if(loaded){const old=activeCalls.get(loaded.id);activeCalls.set(loaded.id,{...loaded,timeoutId:old?.timeoutId});multiPartyCallRooms.delete(loaded.id);}}catch{const ack=packet[packet.length-1];if(typeof ack==='function')ack({success:false,message:'Call state is temporarily unavailable.'});return next(new Error('Call state unavailable'));}}const call=payload?.callId?activeCalls.get(payload.callId):null;if(!call?.disputeId||!String(event).startsWith('call:')||['call:end','call:reject','call:room:leave'].includes(event))return next();try{const other=Number(call.caller.id)===Number(user.id)?call.receiver.id:call.caller.id;await require('../../services/propertyProtectionService').meeting(user.id,other,call.disputeId);next();}catch{const ack=packet[packet.length-1];if(typeof ack==='function')ack({success:false,message:'Your case meeting access is no longer active.'});next(new Error('Case meeting access denied'));}});
    const wasOffline = addOnlineSocket(socket);

    socket.join(toUserRoom(user.id));
    socket.join(toDeviceRoom(user.id, socketDeviceId(socket)));
    if (socket.data.callConference) {
      socket.join(conferenceRoom(user.id));
      const recoverConference = async () => {
        try {
          const pending = await conference.findPending(db, user.id);
          if (pending && socket.connected) {
            socket.emit('call:incoming', conferenceInvitationPayload(pending.call, pending.entry, user));
          }
        } catch (error) {
          logger.warn('Call invitation recovery failed', { code: error.code || 'recovery_failed' });
        }
      };
      let lastConferenceRecovery = Date.now();
      socket.on('call:conference:recover', () => {
        if (Date.now() - lastConferenceRecovery < 2000) return;
        lastConferenceRecovery = Date.now();
        void recoverConference();
      });
      void recoverConference();
    }
    socket.join(`role:${user.user_type}`);

    // Scoped presence: only self here; other people's status comes from
    // presence:check for specific ids, with live updates to watchers only.
    socket.emit('presence:state', {
      users: [getPublicUser(user)],
    });

    if (wasOffline) {
      for (const watcherId of presenceWatchersFor(user.id)) {
        io.to(toUserRoom(watcherId)).emit('presence:online', { user: getPublicUser(user) });
      }
    }

    // Reconnect inside the disconnect-grace window: cancel the pending end,
    // reclaim ownership if this is a new device and the old one is still
    // gone, and tell the peer so it can ICE-restart.
    for (const entry of Array.from(disconnectGrace.values())) {
      if (Number(entry.userId) !== Number(user.id)) continue;
      const call = activeCalls.get(entry.callId);
      if (!call || call.status !== 'accepted') { clearDisconnectGrace(entry.callId, user.id); continue; }
      if (entry.deviceId !== socketDeviceId(socket) && isDeviceOnline(user.id, entry.deviceId)) continue;
      clearDisconnectGrace(entry.callId, user.id);
      if (entry.guest) {
        // Guest seat reclaim: previous device is gone (checked above),
        // so this device becomes the guest owner.
        void conference.ready(db, call.id, user, socketDeviceId(socket), true)
          .then(({ call: updated }) => {
            const latest = activeCalls.get(call.id);
            if (latest) activeCalls.set(call.id, { ...latest, conference: updated.conference });
            const payload = conference.state(updated);
            for (const person of payload.people) io.to(toUserRoom(person.id)).emit('call:conference:state', payload);
          }).catch(() => {});
      }
      if (Number(call.caller?.id) === Number(user.id)) call.callerDeviceId = socketDeviceId(socket);
      if (Number(call.receiver?.id) === Number(user.id)) {
        call.answeredByDeviceId = socketDeviceId(socket);
        call.receiverDeviceId = socketDeviceId(socket);
        call.answeredBySocketId = socket.id;
      }
      activeCalls.set(call.id, call);
      void bridge.save(call).catch(() => {});
      emitToCallPeer(io, call, user.id, 'call:peer-reconnected', {});
      socket.emit('call:peer-reconnected', { callId: call.id, userId: Number(user.id), self: true });
    }

    socket.on('presence:check', (payload = {}, callback) => {
      const rate = consumeCallRateLimit(`presence:${user.id}`, CALL_RATE_LIMITS.presenceCheckPerMinute);
      if (!rate.allowed) {
        if (typeof callback === 'function') {
          callback({ success: false, code: 'RATE_LIMITED', retryAfterMs: rate.retryAfterMs, statuses: {} });
        }
        return;
      }
      const userIds = [...new Set((Array.isArray(payload.userIds) ? payload.userIds : [])
        .map((userId) => Number(userId))
        .filter((userId) => Number.isInteger(userId) && userId > 0))]
        .slice(0, MAX_PRESENCE_CHECK_IDS);
      watchPresence(user.id, userIds);
      const statuses = Object.fromEntries(
        userIds.map((userId) => [String(userId), isUserOnline(userId)])
      );

      if (typeof callback === 'function') {
        callback({ success: true, statuses });
      }
    });

    socket.data.lastPresenceAt = Date.now();
    socket.on('presence:ping', (payload = {}, callback) => {
      socket.data.lastPresenceAt = Date.now();
      if (typeof callback === 'function') callback({ success: true, online: true, serverTime: Date.now() });
    });

    socket.on('support:available', (payload = {}, callback) => {
      try {
        const role = String(user.user_type || '').toLowerCase();
        if (!SUPPORT_AGENT_ROLES.has(role)) {
          throw new Error('Only support agents can set availability');
        }

        if (payload.available) {
          supportAvailability.set(String(user.id), true);
        } else {
          supportAvailability.delete(String(user.id));
        }

        if (typeof callback === 'function') {
          callback({ success: true, available: Boolean(payload.available) });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ success: false, message: error.message });
        }
      }
    });

    socket.on('message:typing', async (payload = {}, callback) => {
      try {
        const receiverId = Number(payload.receiverId || payload.receiver_id);
        if (!Number.isInteger(receiverId) || receiverId <= 0 || receiverId === Number(user.id)) {
          throw new Error('Select a valid message recipient');
        }

        const receiverResult = await db.query(
          `SELECT id, user_type
           FROM users
           WHERE id = $1
             AND deleted_at IS NULL
             AND COALESCE(is_active, TRUE) = TRUE
           LIMIT 1`,
          [receiverId]
        );
        const receiver = receiverResult.rows[0];
        if (!receiver) {
          throw new Error('Message recipient is not available');
        }

        const senderRole = String(user.user_type || '').toLowerCase();
        const receiverRole = String(receiver.user_type || '').toLowerCase();
        const canMessage =
          (senderRole === 'super_admin' &&
            ['admin', 'lga_admin', 'tenant', 'landlord'].includes(receiverRole)) ||
          (['admin', 'lga_admin'].includes(senderRole) &&
            ['tenant', 'landlord', 'super_admin'].includes(receiverRole)) ||
          (['tenant', 'landlord'].includes(senderRole) &&
            ['admin', 'lga_admin', 'super_admin'].includes(receiverRole));

        if (!canMessage) {
          throw new Error('You are not allowed to message this user');
        }

        io.to(toUserRoom(receiverId)).emit('message:typing', {
          user_id: user.id,
          user_name: user.full_name || user.email || 'Amana RentalHub user',
          receiver_id: receiverId,
          is_typing: Boolean(payload.isTyping ?? payload.is_typing),
        });

        if (typeof callback === 'function') {
          callback({ success: true });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ success: false, message: error.message });
        }
      }
    });

    socket.on('ticket:typing', async (payload = {}) => {
      try {
        const ticketId = Number(payload.ticketId || payload.ticket_id);
        if (!Number.isInteger(ticketId) || ticketId <= 0) return;

        const ticketResult = await db.query(
          `SELECT id, user_id, assigned_to
           FROM support_tickets
           WHERE id = $1
           LIMIT 1`,
          [ticketId]
        );
        const ticket = ticketResult.rows[0];
        if (!ticket) return;

        const isAdmin = SUPPORT_ADMIN_ROLES.has(String(user.user_type || '').toLowerCase());
        const eventPayload = {
          ticketId,
          userId: user.id,
          userName: user.full_name || user.email || 'User',
          isAdmin,
        };

        if (isAdmin) {
          if (ticket.user_id) {
            io.to(toUserRoom(ticket.user_id)).emit('ticket:typing', eventPayload);
          } else {
            io.of('/guest').to(`ticket:guest:${ticketId}`).emit('ticket:typing', eventPayload);
          }
          return;
        }

        if (Number(ticket.user_id) !== Number(user.id)) return;

        if (ticket.assigned_to) {
          io.to(toUserRoom(ticket.assigned_to)).emit('ticket:typing', eventPayload);
        } else {
          for (const role of SUPPORT_ADMIN_ROLES) {
            io.to(`role:${role}`).emit('ticket:typing', eventPayload);
          }
        }
      } catch (error) {
        logger.error('ticket:typing socket error:', error.message);
      }
    });

    socket.on('transportation:join_booking', async (payload = {}, callback) => {
      try {
        const bookingId = Number(payload.bookingId || payload.booking_id);
        if (!Number.isInteger(bookingId) || bookingId <= 0) {
          if (typeof callback === 'function') callback({ success: false, message: 'Invalid booking ID' });
          return;
        }
        socket.join(`transportation:booking:${bookingId}`);
        if (typeof callback === 'function') callback({ success: true, bookingId });
      } catch (err) {
        if (typeof callback === 'function') callback({ success: false, message: err.message });
      }
    });

    socket.on('transportation:leave_booking', (payload = {}) => {
      try {
        const bookingId = Number(payload.bookingId || payload.booking_id);
        if (bookingId > 0) {
          socket.leave(`transportation:booking:${bookingId}`);
        }
      } catch (e) {}
    });

    socket.on('transportation:driver_location', async (payload = {}, callback) => {
      try {
        const TransportationTrackingService = require('../../services/transportationTrackingService');
        const bookingId = Number(payload.bookingId || payload.booking_id);
        if (!bookingId) {
          if (typeof callback === 'function') callback({ success: false, message: 'Booking ID required' });
          return;
        }

        const booking = await TransportationTrackingService.getBookingForTracking(bookingId);
        if (!booking) {
          if (typeof callback === 'function') callback({ success: false, message: 'Booking not found' });
          return;
        }

        if (!TransportationTrackingService.isAuthorizedDriver(booking, user)) {
          if (typeof callback === 'function') callback({ success: false, message: 'Unauthorized driver' });
          return;
        }

        const result = await TransportationTrackingService.recordLocationPing({
          bookingId,
          driverId: user.id,
          latitude: payload.latitude,
          longitude: payload.longitude,
          accuracy: payload.accuracy,
          heading: payload.heading,
          speed: payload.speed,
          altitude: payload.altitude,
          batteryLevel: payload.battery_level,
          isMocked: payload.is_mocked
        });

        if (typeof callback === 'function') callback({ success: true, data: result });
      } catch (err) {
        if (typeof callback === 'function') callback({ success: false, message: err.message });
      }
    });

    socket.on('fumigation:join_booking', async (payload = {}, callback) => {
      try {
        const bookingId = Number(payload.bookingId || payload.booking_id);
        if (!Number.isInteger(bookingId) || bookingId <= 0) {
          if (typeof callback === 'function') callback({ success: false, message: 'Invalid booking ID' });
          return;
        }
        socket.join(`fumigation:booking:${bookingId}`);
        if (typeof callback === 'function') callback({ success: true, bookingId });
      } catch (err) {
        if (typeof callback === 'function') callback({ success: false, message: err.message });
      }
    });

    socket.on('fumigation:leave_booking', (payload = {}) => {
      try {
        const bookingId = Number(payload.bookingId || payload.booking_id);
        if (bookingId > 0) {
          socket.leave(`fumigation:booking:${bookingId}`);
        }
      } catch (e) {}
    });

    socket.on('fumigation:team_location', async (payload = {}, callback) => {
      try {
        const FumigationTrackingService = require('../../services/fumigationTrackingService');
        const bookingId = Number(payload.bookingId || payload.booking_id);
        if (!bookingId) {
          if (typeof callback === 'function') callback({ success: false, message: 'Booking ID required' });
          return;
        }

        const booking = await FumigationTrackingService.getBookingForTracking(bookingId);
        if (!booking) {
          if (typeof callback === 'function') callback({ success: false, message: 'Booking not found' });
          return;
        }

        if (!FumigationTrackingService.isAuthorizedTeam(booking, user)) {
          if (typeof callback === 'function') callback({ success: false, message: 'Unauthorized specialist team' });
          return;
        }

        const result = await FumigationTrackingService.recordLocationPing({
          bookingId,
          teamId: user.id,
          latitude: payload.latitude,
          longitude: payload.longitude,
          accuracy: payload.accuracy,
          heading: payload.heading,
          speed: payload.speed,
          altitude: payload.altitude,
          batteryLevel: payload.battery_level,
          isMocked: payload.is_mocked
        });

        if (typeof callback === 'function') callback({ success: true, data: result });
      } catch (err) {
        if (typeof callback === 'function') callback({ success: false, message: err.message });
      }
    });

    socket.on('call:invite', async (payload = {}, callback) => {
      const receiverId = Number(payload.receiverId || payload.receiver_id);
      const reserved = Number.isInteger(receiverId) && receiverId > 0
        && receiverId !== Number(user.id)
        ? reserveCallUsers([user.id, receiverId])
        : false;
      if (Number.isInteger(receiverId) && receiverId > 0 && receiverId !== Number(user.id) && !reserved) {
        if (typeof callback === 'function') {
          callback({ success: false, code: 'BUSY', message: 'That person is already on another call. Please try again shortly.' });
        }
        return;
      }
      try {
        checkCallRate(`invite:${user.id}`, CALL_RATE_LIMITS.invitePerMinute);
        if (reserved) {
          checkCallRate(`invite-pair:${user.id}:${receiverId}`, CALL_RATE_LIMITS.invitePairPerMinute);
        }
        const caseContext=payload.disputeId?await require('../../services/propertyProtectionService').meeting(user.id,receiverId,Number(payload.disputeId)):null;
        const callType = CALL_TYPES.has(payload.callType)
          ? payload.callType
          : 'audio';

        if (!receiverId || receiverId === Number(user.id)) {
          throw new Error('Select a valid call recipient');
        }

        const receiverResult = await db.query(
          `SELECT id, full_name, email, user_type, passport_photo_url, deleted_at, is_active,
                  assigned_state, assigned_city, assigned_lga, assigned_zone
           FROM users
           WHERE id = $1
           LIMIT 1`,
          [receiverId]
        );

        const receiver = receiverResult.rows[0];
        if (!receiver || receiver.deleted_at || receiver.is_active === false) {
          throw new Error('Call recipient is not available');
        }

        if (!caseContext) {
          const callPermission = await canUserInitiateDirectCall(user, receiver, db);
          if (!callPermission.allowed) {
            throw new Error(callPermission.message || 'You are not authorized to call this user directly');
          }
        }

        if(caseContext&&!['audio','video'].includes(callType))throw new Error('Case meetings use audio or video.');
        if (findBusyCall(activeCalls.values(), user.id)) {
          throw busyError('You are already on a call. End it before starting another.');
        }
        if (findBusyCall(activeCalls.values(), receiver.id)) {
          throw busyError('That person is already on another call. Please try again shortly.');
        }
        const propertyId = payload.propertyId ? Number(payload.propertyId) : null;
        if (payload.propertyId && (!Number.isInteger(propertyId) || propertyId <= 0)) {
          throw new Error('Select a valid property for this call');
        }
        // Property title always comes from the server record, never the client.
        let serverPropertyTitle = '';
        if (propertyId && !caseContext) {
          const access = await validateCallRoomParticipantAccess({
            propertyId,
            userId: user.id,
            targetUserId: receiver.id,
          });
          if (!access.allowed) {
            throw new Error(access.message || 'This user cannot be called for this property.');
          }
          serverPropertyTitle = access.propertyTitle || '';
        }

        const call = {
          id: crypto.randomUUID(),
          caller: getCallParticipant(user, receiver),
          receiver: getCallParticipant(receiver, user),
          callType,
          propertyId: caseContext?caseContext.property_id:propertyId,
          disputeId:caseContext?.id||null,
          protectionPropertyId:caseContext?.protection_property_id||null,
          propertyTitle: String(caseContext?.title || serverPropertyTitle || '').slice(0, 200),
          status: 'ringing',
          callerDeviceId: socketDeviceId(socket),
          createdAt: new Date().toISOString(),
        };

        call.timeoutId = setTimeout(async () => {
          try{const stored=await bridge.load(call.id);if(stored&&stored.status!=='ringing')return;}catch{return;}
          const currentCall = activeCalls.get(call.id);
          if (!currentCall || currentCall.status !== 'ringing') return;

          currentCall.status = 'missed';
          clearDisconnectGrace(call.id);
          activeCalls.delete(call.id);
          const endedAt = new Date().toISOString();
          void recordCallSession(currentCall, 'missed', { endedAt });
          void notifyMissedCall(io, currentCall, endedAt);
          void logVirtualTourAudit(
            currentCall,
            'VIRTUAL_TOUR_MISSED',
            currentCall.caller?.id || null
          );
          emitCallEvent(io, currentCall, 'call:missed', {
            endedAt,
          });
          emitCallRecordUpdated(io, currentCall, 'missed', endedAt);
        }, CALL_RING_TIMEOUT_MS);

        call.participants = normalizeRoomParticipants([
          { id: call.caller.id, name: call.caller.full_name || call.caller.name || 'Caller', role: 'caller', status: 'connected' },
          { id: call.receiver.id, name: call.receiver.full_name || call.receiver.name || 'Receiver', role: 'receiver', status: 'connected' },
        ]);

        activeCalls.set(call.id, call);
        ensureCallRoom(call);
        await recordCallSession(call, 'ringing');
        await recordCallRoomEvent({
          callId: call.id,
          action: 'created',
          actorUserId: user.id,
          targetUserId: receiver.id,
          metadata: {
            callType: call.callType,
            propertyId: call.propertyId,
    ...(call.disputeId?{disputeId:call.disputeId,protectionPropertyId:call.protectionPropertyId}:{}),
            propertyTitle: call.propertyTitle,
          },
        });
        await logVirtualTourAudit(call, 'VIRTUAL_TOUR_REQUESTED', user.id);

        io.to(toUserRoom(receiver.id)).emit('call:incoming', {
          callId: call.id,
          callType: call.callType,
          propertyId: call.propertyId,
    ...(call.disputeId?{disputeId:call.disputeId,protectionPropertyId:call.protectionPropertyId}:{}),
          propertyTitle: call.propertyTitle,
          status: call.status,
          caller: call.caller,
          createdAt: call.createdAt,
        });

        void require('../../services/callSoundService').notifyIncoming(call, receiver).catch(() => logger.warn('Incoming call push could not be sent'));

        socket.emit('call:outgoing', {
          callId: call.id,
          callType: call.callType,
          propertyId: call.propertyId,
    ...(call.disputeId?{disputeId:call.disputeId,protectionPropertyId:call.protectionPropertyId}:{}),
          propertyTitle: call.propertyTitle,
          status: call.status,
          receiver: call.receiver,
          createdAt: call.createdAt,
          receiverOnline: isUserOnline(receiver.id),
        });

        if (typeof callback === 'function') {
          callback({
            success: true,
            call: {
              ...require('../../services/callSoundService').invitation(call),
              callId: call.id,
              status: call.status,
              receiver: call.receiver,
              receiverOnline: isUserOnline(receiver.id),
            },
          });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({
            success: false, message: error.message,
            ...(error.code ? { code: error.code } : {}),
            ...(error.retryAfterMs ? { retryAfterMs: error.retryAfterMs } : {}),
          });
        }
      } finally {
        if (reserved) releaseCallUsers([user.id, receiverId]);
      }
    });

    socket.on('call:support', async (payload = {}, callback) => {
      const reservedCaller = reserveCallUsers([user.id]);
      let reservedAgentId = null;
      if (!reservedCaller) {
        if (typeof callback === 'function') {
          callback({ success: false, code: 'BUSY', message: 'You are already on a call. End it before starting another.' });
        }
        return;
      }
      try {
        checkCallRate(`invite:${user.id}`, CALL_RATE_LIMITS.invitePerMinute);
        if (findBusyCall(activeCalls.values(), user.id)) {
          throw busyError('You are already on a call. End it before starting another.');
        }
        if (!canSupportCall(user)) {
          throw new Error('Your role cannot initiate a customer support queue call');
        }

        const callerLoc = await resolveCallerLocation(user.id);
        const target = await findAvailableSupportAgent(callerLoc);

        if (!target) {
          if (typeof callback === 'function') {
            callback({
              success: false,
              code: 'NO_AGENT',
              message: 'No support agent is available right now. Please leave a message.',
            });
          }
          return;
        }

        if (!reserveCallUsers([target.userId])) {
          if (typeof callback === 'function') {
            callback({
              success: false,
              code: 'NO_AGENT',
              message: 'No support agent is available right now. Please leave a message.',
            });
          }
          return;
        }
        reservedAgentId = target.userId;
        const receiverResult = await db.query(
          `SELECT id, full_name, email, user_type, passport_photo_url, deleted_at, is_active
           FROM users
           WHERE id = $1
           LIMIT 1`,
          [target.userId]
        );
        const receiver = receiverResult.rows[0];

        if (!receiver || receiver.deleted_at || receiver.is_active === false) {
          throw new Error('Support agent is not available');
        }

        const call = {
          id: crypto.randomUUID(),
          caller: getCallParticipant(user, receiver),
          receiver: getCallParticipant(receiver, user),
          callType: 'audio',
          propertyId: null,
          propertyTitle: '',
          status: 'ringing',
          isSupport: true,
          supportTier: target.tier,
          callerDeviceId: socketDeviceId(socket),
          createdAt: new Date().toISOString(),
        };

        call.timeoutId = setTimeout(() => {
          const currentCall = activeCalls.get(call.id);
          if (!currentCall || currentCall.status !== 'ringing') return;

          currentCall.status = 'missed';
          clearDisconnectGrace(call.id);
          activeCalls.delete(call.id);
          const endedAt = new Date().toISOString();
          void recordCallSession(currentCall, 'missed', { endedAt });
          void notifyMissedCall(io, currentCall, endedAt);
          emitCallEvent(io, currentCall, 'call:missed', { endedAt });
          emitCallRecordUpdated(io, currentCall, 'missed', endedAt);
        }, CALL_RING_TIMEOUT_MS);

        activeCalls.set(call.id, call);
        await recordCallSession(call, 'ringing');

        io.to(toUserRoom(receiver.id)).emit('call:incoming', {
          callId: call.id,
          callType: call.callType,
          propertyId: call.propertyId,
    ...(call.disputeId?{disputeId:call.disputeId,protectionPropertyId:call.protectionPropertyId}:{}),
          propertyTitle: call.propertyTitle,
          status: call.status,
          caller: call.caller,
          isSupport: true,
          supportTier: call.supportTier,
          createdAt: call.createdAt,
        });

        void require('../../services/callSoundService').notifyIncoming(call, receiver).catch(() => logger.warn('Incoming call push could not be sent'));

        socket.emit('call:outgoing', {
          callId: call.id,
          callType: call.callType,
          propertyId: call.propertyId,
    ...(call.disputeId?{disputeId:call.disputeId,protectionPropertyId:call.protectionPropertyId}:{}),
          propertyTitle: call.propertyTitle,
          status: call.status,
          receiver: call.receiver,
          isSupport: true,
          supportTier: call.supportTier,
          createdAt: call.createdAt,
          receiverOnline: isUserOnline(receiver.id),
        });

        if (typeof callback === 'function') {
          callback({
            success: true,
            call: {
              ...require('../../services/callSoundService').invitation(call),
              callId: call.id,
              status: call.status,
              receiver: call.receiver,
              receiverOnline: isUserOnline(receiver.id),
              isSupport: true,
              supportTier: call.supportTier,
            },
          });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({
            success: false, message: error.message,
            ...(error.code ? { code: error.code } : {}),
            ...(error.retryAfterMs ? { retryAfterMs: error.retryAfterMs } : {}),
          });
        }
      } finally {
        releaseCallUsers([user.id]);
        if (reservedAgentId) releaseCallUsers([reservedAgentId]);
      }
    });

    socket.on('call:alert-presented', async (payload = {}, callback) => {
      if (!/^[0-9a-f-]{36}$/i.test(payload.callId || '')) return;
      try {
        const confirmed = await require('../../services/callNotificationActions').confirmAlertPresented(
          db, payload.callId, user.id, require('./realtimeEmitter').emitToUser
        );
        if (typeof callback === 'function') callback({ success: confirmed });
      } catch {
        if (typeof callback === 'function') callback({ success: false });
      }
    });

    const emitConference = call => {
      const payload = conference.state(call);
      for (const person of payload.people) io.to(toUserRoom(person.id)).emit('call:conference:state', payload);
    };
    const respondToConference = async (call, accept, callback) => {
      try {
        if (!socket.data.callConference) throw Error('Refresh Amana RentalHub or update your app before joining this call.');
        if (accept) {
          const hostId = Number(call.hostUserId || call.caller?.id);
          const lookup = await db.query(`SELECT id, user_type, is_active, assigned_state, assigned_city, assigned_lga, assigned_zone
            FROM users WHERE id=$1 AND deleted_at IS NULL AND is_active IS TRUE AND account_suspended_at IS NULL`, [hostId]);
          const actor = lookup.rows[0];
          if (!actor || !await participantPicker.allowedTarget({
            db, actor, call, target: user, propertyAccess: validateCallRoomParticipantAccess,
            caseAccess: (...args) => require('../../services/propertyProtectionService').meeting(...args),
          })) throw Error('You are no longer allowed to join this call.');
        }
        const { call: joined } = await conference.respond(db, call.id, user, accept, socketDeviceId(socket));
        if (accept) {
          socket.emit('call:accepted', { ...buildSignalPayload(joined, user.id),
            roomGuest: true, status: 'accepted', answeredByDeviceId: socketDeviceId(socket),
            conference: conference.state(joined) });
          await recordCallRoomEvent({ callId: call.id, action: 'add_participant',
            actorUserId: Number(call.hostUserId || call.caller?.id), targetUserId: user.id });
        }
        io.to(toUserRoom(user.id)).emit('call:conference:invite-expired', { callId: call.id });
        emitConference(joined);
        callback?.({ success: true });
      } catch (error) { callback?.({ success: false, message: error.message }); }
    };

    socket.on('call:conference:ready', async (payload = {}, callback) => {
      try {
        if (!socket.data.callConference) throw Error('Update Amana RentalHub before joining.');
        const knownGuest = (activeCalls.get(payload.callId)?.conference?.guests || [])
          .find(person => Number(person.id) === Number(user.id));
        const allowDeviceReclaim = !knownGuest?.deviceId
          || knownGuest.deviceId === socketDeviceId(socket)
          || !isDeviceOnline(user.id, knownGuest.deviceId);
        const { call } = await conference.ready(db, payload.callId, user, socketDeviceId(socket), allowDeviceReclaim);
        emitConference(call);
        callback?.({ success: true, data: conference.state(call) });
      } catch (error) { callback?.({ success: false, message: error.message }); }
    });
    socket.on('call:conference:signal', (payload = {}, callback) => {
      const call = activeCalls.get(payload.callId);
      const { target, description, candidate } = payload;
      const cleanDescription = description ? sanitizeSignalDescription(description) : null;
      const cleanCandidate = !description ? sanitizeIceCandidate(candidate) : null;
      const rate = consumeCallRateLimit(
        `${cleanCandidate ? 'ice' : 'signal'}:${user.id}:${payload.callId}`,
        cleanCandidate ? CALL_RATE_LIMITS.icePerMinute : CALL_RATE_LIMITS.signalPerMinute
      );
      if (!rate.allowed || !isOwnerSocket(call, socket) || !conference.canRelay(call, user.id, target) || (!cleanDescription && !cleanCandidate)) {
        callback?.({ success: false, ...(rate.allowed ? {} : { code: 'RATE_LIMITED', retryAfterMs: rate.retryAfterMs }) });
        return;
      }
      const targetOwner = ownerDeviceFor(call, target);
      io.to(targetOwner ? toDeviceRoom(Number(target), targetOwner) : toUserRoom(Number(target))).emit('call:conference:signal', {
        callId: call.id, from: user.id,
        ...(cleanDescription ? { description: cleanDescription } : { candidate: cleanCandidate }),
      });
      callback?.({ success: true });
    });

    socket.on('call:accept', async (payload = {}, callback) => {
      const controlRate = consumeCallRateLimit(`control:${user.id}`, CALL_RATE_LIMITS.controlPerMinute);
      if (!controlRate.allowed) {
        if (typeof callback === 'function') callback({ success: false, code: 'RATE_LIMITED', retryAfterMs: controlRate.retryAfterMs, message: 'Too many call requests. Please wait a moment and try again.' });
        return;
      }
      let call = activeCalls.get(payload.callId);
      if (call?.status === 'accepted' && !isCallParticipant(call, user.id)) {
        return respondToConference(call, true, callback);
      }
      if (call?.status === 'accepted' && Number(call.receiver.id) === Number(user.id) && !isOwnerSocket(call, socket)) {
        // Another device of this account already answered: stop ringing here.
        socket.emit('call:answered-elsewhere', { callId: call.id, acceptedAt: call.acceptedAt || null });
        if (typeof callback === 'function') {
          callback({ success: false, code: 'ANSWERED_ELSEWHERE', message: 'Answered on another device' });
        }
        return;
      }
      if (!call || call.status !== 'ringing') {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Call is no longer available' });
        }
        return;
      }

      if (Number(call.receiver.id) !== Number(user.id)) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Only the receiver can accept this call' });
        }
        return;
      }

      call = { ...call, status: 'accepted', acceptedAt: new Date().toISOString(), answeredAt: new Date().toISOString(), answeredByDeviceId: socketDeviceId(socket), receiverDeviceId: socketDeviceId(socket), answeredBySocketId: socket.id };
      call.answeredAt = call.acceptedAt;
      call.participants = ensureCallRoom(call)?.participants || call.participants || normalizeRoomParticipants([
        { id: call.caller.id, name: call.caller.full_name || call.caller.name || 'Caller', role: 'caller', status: 'connected' },
        { id: call.receiver.id, name: call.receiver.full_name || call.receiver.name || 'Receiver', role: 'receiver', status: 'connected' },
      ]);
      if (await recordCallSession(call, 'accepted', { startedAt: call.acceptedAt }) === false) {
        socket.emit('call:answered-elsewhere', { callId: call.id });
        if (typeof callback === 'function') callback({ success: false, code: 'ANSWERED_ELSEWHERE', message: 'Answered on another device' });
        return;
      }
      clearCallTimer(call);
      activeCalls.set(call.id, call);
      await recordCallRoomEvent({
        callId: call.id,
        action: 'accepted',
        actorUserId: user.id,
        metadata: {
          acceptedAt: call.acceptedAt,
        },
      });
      await logVirtualTourAudit(call, 'VIRTUAL_TOUR_ACCEPTED', user.id);
      // Only the initiating and answering devices enter the media call; every
      // other device of both accounts stops ringing and stays passive.
      const acceptedPayload = { ...buildSignalPayload(call, user.id), status: 'accepted', acceptedAt: call.acceptedAt, connectedAt: call.acceptedAt, participants: call.participants };
      if (call.callerDeviceId) io.to(toDeviceRoom(call.caller.id, call.callerDeviceId)).emit('call:accepted', acceptedPayload);
      else io.to(toUserRoom(call.caller.id)).emit('call:accepted', acceptedPayload);
      socket.emit('call:accepted', acceptedPayload);
      for (const id of [call.caller.id, call.receiver.id]) {
        const owner = ownerDeviceFor(call, id);
        if (owner) io.to(toUserRoom(id)).except(toDeviceRoom(id, owner)).emit('call:answered-elsewhere', { callId: call.id, acceptedAt: call.acceptedAt });
      }
      emitCallRoomUpdate(io, call, { status: 'accepted', action: 'accept' });

      if (typeof callback === 'function') {
        callback({ success: true, callId: call.id, acceptedAt: call.acceptedAt, connectedAt: call.acceptedAt });
      }
    });

    socket.on('call:reject', async (payload = {}, callback) => {
      const controlRate = consumeCallRateLimit(`control:${user.id}`, CALL_RATE_LIMITS.controlPerMinute);
      if (!controlRate.allowed) {
        if (typeof callback === 'function') callback({ success: false, code: 'RATE_LIMITED', retryAfterMs: controlRate.retryAfterMs, message: 'Too many call requests. Please wait a moment and try again.' });
        return;
      }
      let call = activeCalls.get(payload.callId);
      if (call?.status === 'accepted' && !isCallParticipant(call, user.id)) {
        return respondToConference(call, false, callback);
      }
      if (!call) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Call is no longer available' });
        }
        return;
      }

      if (Number(call.receiver.id) !== Number(user.id)) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Only the receiver can reject this call' });
        }
        return;
      }
      if (call.status === 'accepted' && !isOwnerSocket(call, socket)) {
        socket.emit('call:answered-elsewhere', { callId: call.id, acceptedAt: call.acceptedAt || null });
        if (typeof callback === 'function') callback({ success: false, code: 'ANSWERED_ELSEWHERE', message: 'Answered on another device' });
        return;
      }

      call = { ...call, status: 'rejected', durationSeconds: 0 };
      const endedAt = new Date().toISOString();
      if (await recordCallSession(call, 'rejected', { endedAt, durationSeconds: 0 }) === false) {
        if (typeof callback === 'function') callback({ success: false, message: 'This call has already changed.' });
        return;
      }
      clearCallTimer(call);
      clearDisconnectGrace(call.id);
      activeCalls.delete(call.id);
      await logVirtualTourAudit(call, 'VIRTUAL_TOUR_REJECTED', user.id);
      const declineMessage = String(payload?.message || '').trim().slice(0, 200);
      emitCallEvent(io, call, 'call:rejected', {
        endedAt,
        ...(declineMessage ? { declineMessage } : {}),
      });
      emitCallRecordUpdated(io, call, 'rejected', endedAt);

      if (typeof callback === 'function') {
        callback({ success: true, callId: call.id });
      }
    });

    socket.on('call:end', async (payload = {}, callback) => {
      const controlRate = consumeCallRateLimit(`control:${user.id}`, CALL_RATE_LIMITS.controlPerMinute);
      if (!controlRate.allowed) {
        if (typeof callback === 'function') callback({ success: false, code: 'RATE_LIMITED', retryAfterMs: controlRate.retryAfterMs, message: 'Too many call requests. Please wait a moment and try again.' });
        return;
      }
      const call = activeCalls.get(payload.callId);
      if (!call) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Call is no longer available' });
        }
        return;
      }

      const isParticipant =
        Number(call.caller.id) === Number(user.id) ||
        Number(call.receiver.id) === Number(user.id);

      if (!isParticipant) {
        if (call.conference?.guests?.some(person => Number(person.id) === Number(user.id))) {
          if (!isOwnerSocket(call, socket)) {
            callback?.({ success: false, code: 'ANSWERED_ELSEWHERE', message: 'This call is active on another device' });
            return;
          }
          try {
            const { call: updated } = await conference.leave(db, call.id, user, user.id);
            emitConference(updated);
            io.to(toUserRoom(user.id)).emit('call:ended', { callId: call.id });
            callback?.({ success: true, callId: call.id });
          } catch (error) { callback?.({ success: false, message: error.message }); }
          return;
        }
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Only call participants can end this call' });
        }
        return;
      }

      if (!isOwnerSocket(call, socket)) {
        // Passive device of a participant: never end/interfere with the call
        // being handled on the answering/initiating device.
        if (typeof callback === 'function') callback({ success: false, code: 'ANSWERED_ELSEWHERE', message: 'This call is active on another device' });
        return;
      }
      clearCallTimer(call);
      clearDisconnectGrace(call.id);
      const wasUnanswered = call.status === 'ringing' && !call.acceptedAt;
      const finalStatus = wasUnanswered ? 'missed' : 'ended';
      call.status = finalStatus;
      activeCalls.delete(call.id);
      multiPartyCallRooms.delete(String(call.id));
      const endedAt = new Date().toISOString();
      if (call.conference) {
        for (const person of [...call.conference.guests, ...call.conference.invites]) {
          io.to(toUserRoom(person.id)).emit('call:ended', { callId: call.id });
        }
      }
      call.endedAt = endedAt;
      call.durationSeconds = computeDurationSeconds(call.acceptedAt || call.answeredAt, endedAt);
      await recordCallSession(call, finalStatus, { endedAt, startedAt: call.acceptedAt || null, durationSeconds: call.durationSeconds });
      if (wasUnanswered) {
        void notifyMissedCall(io, call, endedAt);
        await logVirtualTourAudit(call, 'VIRTUAL_TOUR_MISSED', user.id);
        emitCallEvent(io, call, 'call:missed', { endedAt, durationSeconds: 0 });
      } else {
        await logVirtualTourAudit(call, 'VIRTUAL_TOUR_ENDED', user.id);
        emitCallEvent(io, call, 'call:ended', { endedAt, acceptedAt: call.acceptedAt || null, durationSeconds: call.durationSeconds });
      }
      emitCallRecordUpdated(io, call, finalStatus, endedAt);

      if (typeof callback === 'function') {
        callback({ success: true, callId: call.id });
      }
    });

    socket.on('call:room:join', async (payload = {}, callback) => {
      try {
        const call = activeCalls.get(payload.callId);
        if (!call || call.status !== 'accepted') {
          throw new Error('This call room is not active');
        }
        if (!isCallParticipant(call, user.id) && !call.participants?.some((participant) => Number(participant.id) === Number(user.id))) {
          throw new Error('You are not a participant in this call');
        }
        if (isCallParticipant(call, user.id) && !isOwnerSocket(call, socket)) {
          throw new Error('This call is active on another device');
        }

        const room = ensureCallRoom(call);
        const existing = room.participants.find((participant) => Number(participant.id) === Number(user.id));
        if (existing) {
          existing.role = String(payload.role || existing.role || 'participant');
          existing.status = 'connected';
        } else {
          const roomUpdate = addParticipantToRoom(room.participants, {
            id: Number(user.id),
            name: user.full_name || user.email || 'Support participant',
            role: String(payload.role || 'participant'),
            status: 'connected',
          });
          if (!roomUpdate.added) {
            throw new Error(roomUpdate.message || 'This call room is full.');
          }
          room.participants = roomUpdate.participants;
        }

        call.participants = room.participants.map((participant) => ({
          ...participant,
          userId: participant.id,
        }));
        await recordCallRoomEvent({
          callId: call.id,
          action: 'join',
          actorUserId: user.id,
          metadata: {
            participants: room.participants,
            role: payload.role || 'participant',
          },
        });
        emitCallRoomUpdate(io, call, { action: 'join' });
        if (typeof callback === 'function') {
          callback({ success: true, participants: room.participants });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ success: false, message: error.message });
        }
      }
    });

    const participantPolicy = (call) => ({
      db, actor: user, call, propertyAccess: validateCallRoomParticipantAccess,
      caseAccess: (...args) => require('../../services/propertyProtectionService').meeting(...args),
    });
    let lastParticipantSearchAt = 0;
    socket.on('call:room:eligible-participants', async (payload = {}, callback) => {
      if (typeof callback !== 'function') return;
      if (Date.now() - lastParticipantSearchAt < 250) {
        callback({ success: false, message: 'Please wait a moment before searching again.' });
        return;
      }
      lastParticipantSearchAt = Date.now();
      try {
        const result = await participantPicker.listParticipants({
          ...participantPolicy(activeCalls.get(payload.callId)), search: payload.search,
        });
        callback(result.allowed ? { success: true, people: result.people, full: result.full === true }
          : { success: false, message: 'Only an authorised national admin hosting this call can search for participants.' });
      } catch (error) {
        logger.error('Call participant search failed', { code: error.code || 'lookup_failed' });
        callback({ success: false, message: 'Could not load eligible people. Please try again.' });
      }
    });

    socket.on('call:room:add-participant', async (payload = {}, callback) => {
      try {
        checkCallRate(`invite:${user.id}`, CALL_RATE_LIMITS.invitePerMinute);
        const call = activeCalls.get(payload.callId);
        if (!call || call.status !== 'accepted') {
          throw new Error('This call room is not active');
        }

        const currentHostUserId = Number(call.hostUserId || call.caller?.id || 0);
        if (Number(user.id) !== currentHostUserId) {
          throw new Error('Only the host can add another user to this call');
        }

        const invitedUserId = Number(payload.userId || payload.memberId || payload.receiverId || payload.targetUserId || 0);
        if (!invitedUserId || invitedUserId === Number(user.id)) {
          throw new Error('Select a valid user to add to the call');
        }

        const invitedResult = await db.query(
          `SELECT id, full_name, user_type, deleted_at, is_active, account_suspended_at, account_suspended_reason,
                  assigned_state, assigned_city, assigned_lga, assigned_zone
           FROM users
           WHERE id = $1
           LIMIT 1`,
          [invitedUserId]
        );
        const invitedUser = invitedResult.rows[0];

        if (!await participantPicker.allowedTarget({ ...participantPolicy(call), target: invitedUser })) {
          throw new Error('That user is not allowed to join this call.');
        }
        if (findBusyCall(activeCalls.values(), invitedUser.id, call.id)) {
          throw busyError('That person is already on another call. Please try again shortly.');
        }

        const targetRoom = conferenceRoom(invitedUser.id);
        const { call: invitedCall, result: invitation } = await conference.invite(db, call.id, user, invitedUser);
        io.to(targetRoom).emit('call:incoming', conferenceInvitationPayload(invitedCall, invitation, invitedUser));
        const remaining = Math.max(0, invitation.expiresAt - Date.now());
        const expiry = setTimeout(() => io.to(targetRoom).emit('call:conference:invite-expired',
          { callId: call.id, expiresAt: invitation.expiresAt }), remaining);
        expiry.unref?.();
        callback?.({ success: true, expiresAt: invitation.expiresAt });

        void require('./pushNotificationService').sendPushToUser(invitedUser.id, {
          title: 'Amana RentalHub call invitation',
          body: 'Open Amana RentalHub to join before the invitation expires.',
          ttl: Math.max(1, Math.ceil(remaining / 1000)),
          data: { type: 'call_room_invitation', receiverId: invitedUser.id, screen: 'Notifications' },
        }).catch(() => logger.warn('Conference invitation push could not be sent'));
      } catch (error) {
        if (typeof callback === 'function') {
          callback({
            success: false, message: error.message,
            ...(error.code ? { code: error.code } : {}),
            ...(error.retryAfterMs ? { retryAfterMs: error.retryAfterMs } : {}),
          });
        }
      }
    });

    socket.on('call:room:transfer-host', async (payload = {}, callback) => {
      try {
        const call = activeCalls.get(payload.callId);
        if (!call || call.status !== 'accepted') {
          throw new Error('This call room is not active');
        }

        const currentHostUserId = Number(call.hostUserId || call.caller?.id || call.receiver?.id || 0);
        const targetUserId = Number(payload.userId || payload.memberId || payload.targetUserId || 0);
        if (!targetUserId) {
          throw new Error('Select a valid participant to promote to host');
        }

        const room = ensureCallRoom(call);
        const isCurrentHost = Number(user.id) === currentHostUserId || Number(user.id) === Number(call.caller?.id);
        if (!isCurrentHost) {
          throw new Error('Only the current host can transfer host access');
        }

        const transfer = transferCallHost(room.participants, currentHostUserId, targetUserId);
        if (!transfer.transferred) {
          throw new Error(transfer.message || 'Host transfer failed.');
        }

        room.participants = transfer.participants;
        call.participants = room.participants.map((participant) => ({
          ...participant,
          userId: participant.id,
        }));
        call.hostUserId = targetUserId;

        await recordCallRoomEvent({
          callId: call.id,
          action: 'host_transfer',
          actorUserId: user.id,
          targetUserId,
          metadata: {
            previousHostUserId: currentHostUserId,
            newHostUserId: targetUserId,
            participants: room.participants,
          },
        });

        emitCallRoomUpdate(io, call, {
          action: 'host:transfer',
          hostUserId: targetUserId,
          previousHostUserId: currentHostUserId,
        });
        io.to(toUserRoom(targetUserId)).emit('call:room:host-assigned', {
          callId: call.id,
          hostUserId: targetUserId,
          participants: room.participants,
          message: 'You are now the host of this call room.',
        });

        if (typeof callback === 'function') {
          callback({
            success: true,
            participants: room.participants,
            transferred: true,
            message: transfer.message,
          });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ success: false, message: error.message });
        }
      }
    });

    socket.on('call:room:remove-participant', async (payload = {}, callback) => {
      try {
        const call = activeCalls.get(payload.callId);
        if (!call || call.status !== 'accepted') {
          throw new Error('This call room is not active');
        }

        const targetUserId = Number(payload.userId || payload.memberId || payload.targetUserId || 0);
        if (!targetUserId || targetUserId === Number(user.id)) {
          throw new Error('Select a valid participant to remove from the call');
        }

        const currentHostUserId = Number(call.hostUserId || call.caller?.id || 0);
        if (Number(user.id) !== currentHostUserId) {
          throw new Error('Only the host can remove participants from this call');
        }

        if (call.conference?.guests?.some(person => Number(person.id) === targetUserId)) {
          const { call: updated } = await conference.leave(db, call.id, user, targetUserId);
          emitConference(updated);
          io.to(toUserRoom(targetUserId)).emit('call:ended', { callId: call.id });
          callback?.({ success: true });
          return;
        }

        const room = ensureCallRoom(call);
        const removal = removeParticipantFromRoom(room.participants, targetUserId);
        if (!removal.removed) {
          throw new Error(removal.message || 'That participant cannot be removed from this room.');
        }

        room.participants = removal.participants;
        call.participants = room.participants.map((participant) => ({
          ...participant,
          userId: participant.id,
        }));

        await recordCallRoomEvent({
          callId: call.id,
          action: 'remove_participant',
          actorUserId: user.id,
          targetUserId,
          metadata: {
            removedUserId: targetUserId,
            participants: room.participants,
          },
        });

        emitCallRoomUpdate(io, call, {
          action: 'participant:remove',
          removedUserId: targetUserId,
        });
        io.to(toUserRoom(targetUserId)).emit('call:room:removed', {
          callId: call.id,
          removedUserId: targetUserId,
          participants: room.participants,
          message: 'You were removed from the call room.',
        });

        if (typeof callback === 'function') {
          callback({
            success: true,
            participants: room.participants,
            removed: true,
            message: removal.message,
          });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ success: false, message: error.message });
        }
      }
    });

    socket.on('call:room:leave', async (payload = {}, callback) => {
      try {
        const call = activeCalls.get(payload.callId);
        if (!call) {
          throw new Error('This call room is no longer available');
        }

        const room = ensureCallRoom(call);
        const nextParticipants = room.participants.filter((participant) => Number(participant.id) !== Number(user.id));
        room.participants = nextParticipants;
        call.participants = nextParticipants.map((participant) => ({
          ...participant,
          userId: participant.id,
        }));

        if (!room.participants.length) {
          multiPartyCallRooms.delete(String(call.id));
        }

        await recordCallRoomEvent({
          callId: call.id,
          action: 'leave',
          actorUserId: user.id,
          metadata: {
            participants: room.participants,
          },
        });
        emitCallRoomUpdate(io, call, { action: 'leave' });
        if (typeof callback === 'function') {
          callback({ success: true, participants: room.participants });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ success: false, message: error.message });
        }
      }
    });

    let lastCallQualityAt=0;
    socket.on('call:quality',async(payload={},callback)=>{
      const call=activeCalls.get(payload?.callId);const allowed=call?.status==='accepted'&&getOtherParticipantId(call,user.id)&&isOwnerSocket(call,socket);
      if(!allowed||Date.now()-lastCallQualityAt<20000){if(typeof callback==='function')callback({success:false});return;}
      lastCallQualityAt=Date.now();
      try{const recorded=await require('../../services/callCapacityService').recordSample(payload.callId,user.id,payload);if(typeof callback==='function')callback({success:recorded});}
      catch{if(typeof callback==='function')callback({success:false});}
    });
    socket.on('call:signal:media-state', (payload = {}, callback) => {
      const call = activeCalls.get(payload.callId);
      const targetUserId = getOtherParticipantId(call, user.id);
      const rate = consumeCallRateLimit(`signal:${user.id}:${payload.callId}`, CALL_RATE_LIMITS.signalPerMinute);
      if (!rate.allowed || !call || call.status !== 'accepted' || !targetUserId || !isOwnerSocket(call, socket) || !['camera', 'screen', 'off', 'hold'].includes(payload.mode)) {
        if (typeof callback === 'function') callback({ success: false, message: 'Cannot relay media state for this call' });
        return;
      }
      io.to(ownerDeviceFor(call, targetUserId) ? toDeviceRoom(targetUserId, ownerDeviceFor(call, targetUserId)) : toUserRoom(targetUserId)).emit('call:signal:media-state',
        buildSignalPayload(call, user.id, { mode: payload.mode }));
      if (typeof callback === 'function') callback({ success: true });
    });

    socket.on('call:signal:offer', (payload = {}, callback) => {
      const call = activeCalls.get(payload.callId);
      const targetUserId = getOtherParticipantId(call, user.id);
      const description = sanitizeSignalDescription(payload.description, 'offer');
      const rate = consumeCallRateLimit(`signal:${user.id}:${payload.callId}`, CALL_RATE_LIMITS.signalPerMinute);

      if (!rate.allowed || !call || call.status !== 'accepted' || !targetUserId || !isOwnerSocket(call, socket) || !description) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Cannot relay offer for this call' });
        }
        return;
      }

      io.to(ownerDeviceFor(call, targetUserId) ? toDeviceRoom(targetUserId, ownerDeviceFor(call, targetUserId)) : toUserRoom(targetUserId)).emit(
        'call:signal:offer',
        buildSignalPayload(call, user.id, { description })
      );

      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    socket.on('call:signal:answer', (payload = {}, callback) => {
      const call = activeCalls.get(payload.callId);
      const targetUserId = getOtherParticipantId(call, user.id);
      const description = sanitizeSignalDescription(payload.description, 'answer');
      const rate = consumeCallRateLimit(`signal:${user.id}:${payload.callId}`, CALL_RATE_LIMITS.signalPerMinute);

      if (!rate.allowed || !call || call.status !== 'accepted' || !targetUserId || !isOwnerSocket(call, socket) || !description) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Cannot relay answer for this call' });
        }
        return;
      }

      io.to(ownerDeviceFor(call, targetUserId) ? toDeviceRoom(targetUserId, ownerDeviceFor(call, targetUserId)) : toUserRoom(targetUserId)).emit(
        'call:signal:answer',
        buildSignalPayload(call, user.id, { description })
      );

      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    socket.on('call:signal:ice-candidate', (payload = {}, callback) => {
      const call = activeCalls.get(payload.callId);
      const targetUserId = getOtherParticipantId(call, user.id);
      const candidate = sanitizeIceCandidate(payload.candidate);
      const rate = consumeCallRateLimit(`ice:${user.id}:${payload.callId}`, CALL_RATE_LIMITS.icePerMinute);

      if (!rate.allowed || !call || !isCallParticipant(call, user.id) || !targetUserId || !isOwnerSocket(call, socket) || !candidate) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Cannot relay ICE candidate for this call' });
        }
        return;
      }

      io.to(ownerDeviceFor(call, targetUserId) ? toDeviceRoom(targetUserId, ownerDeviceFor(call, targetUserId)) : toUserRoom(targetUserId)).emit(
        'call:signal:ice-candidate',
        buildSignalPayload(call, user.id, { candidate })
      );

      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    socket.on('disconnect', () => {
      const wentOffline = removeOnlineSocket(socket);
      if (wentOffline) {
        supportAvailability.delete(String(user.id));
        for (const watcherId of presenceWatchersFor(user.id)) {
          io.to(toUserRoom(watcherId)).emit('presence:offline', { userId: user.id });
        }
        clearPresenceWatcher(user.id);
      }
      // Owning device of an accepted call vanished and no other socket for
      // that device remains: start the reconnect grace window instead of
      // leaving the call 'accepted' forever.
      if (!isDeviceOnline(user.id, socketDeviceId(socket))) {
        for (const call of activeCalls.values()) {
          if (call.status !== 'accepted') continue;
          if (isCallParticipant(call, user.id)) {
            if (ownerDeviceFor(call, user.id) !== socketDeviceId(socket)) continue;
            scheduleDisconnectGrace(io, bridge, call, user.id, socketDeviceId(socket));
          } else if ((call.conference?.guests || []).some(person => Number(person.id) === Number(user.id))) {
            const owner = ownerDeviceFor(call, user.id);
            // Legacy guest with no claimed device: only when the account
            // is fully offline. Claimed guest: only its owner device.
            if (owner && owner !== socketDeviceId(socket)) continue;
            if (!owner && isUserOnline(user.id)) continue;
            scheduleGuestDisconnectGrace(io, call, user.id, owner || null);
          }
        }
      }
    });
  });

  // Guest namespace for anonymous support ticket conversations
  const guestNsp = io.of('/guest');
  guestNsp.use(async (socket, next) => {
    try {
      if (isGuestSocketAuthRateLimited(socket)) {
        return next(new Error('Guest authentication failed'));
      }

      const {
        ticketId,
        guestAccessToken,
        accessToken,
        email,
      } = socket.handshake.auth || {};
      const normalizedTicketId = Number(ticketId);
      if (!Number.isInteger(normalizedTicketId) || normalizedTicketId <= 0) {
        recordGuestSocketAuthFailure(socket);
        return next(new Error('Guest authentication failed'));
      }

      const result = await db.query(
        `SELECT id, contact_email, guest_access_token_hash,
                guest_access_token_revoked_at, guest_legacy_access_expires_at
         FROM support_tickets
         WHERE id = $1 AND user_id IS NULL
         LIMIT 1`,
        [normalizedTicketId]
      );
      const ticket = result.rows[0];
      const tokenAuthorized = Boolean(
        ticket
          && !ticket.guest_access_token_revoked_at
          && ticket.guest_access_token_hash
          && verifyGuestAccessToken(
            String(guestAccessToken || accessToken || '').trim(),
            ticket.guest_access_token_hash
          )
      );
      const legacyAuthorized = canUseLegacyGuestEmailAccess(ticket, email);

      if (!tokenAuthorized && !legacyAuthorized) {
        recordGuestSocketAuthFailure(socket);
        return next(new Error('Guest authentication failed'));
      }

      if (tokenAuthorized) {
        await db.query(
          `UPDATE support_tickets
           SET guest_access_token_last_used_at = CURRENT_TIMESTAMP
           WHERE id = $1
             AND (
               guest_access_token_last_used_at IS NULL
               OR guest_access_token_last_used_at < CURRENT_TIMESTAMP - INTERVAL '15 minutes'
             )`,
          [normalizedTicketId]
        );
      }

      socket.ticketId = normalizedTicketId;
      socket.contactEmail = ticket.contact_email;
      next();
    } catch (err) {
      recordGuestSocketAuthFailure(socket);
      return next(new Error('Guest authentication failed'));
    }
  });

  guestNsp.on('connection', (socket) => {
    const room = `ticket:guest:${socket.ticketId}`;
    socket.join(room);

    socket.on('ticket:typing', () => {
      socket.to(room).emit('ticket:typing', { ticketId: socket.ticketId, isAdmin: false });
    });

    socket.on('disconnect', () => {});
  });

  return {
    onlineUsers,
    isUserOnline,
    guestNsp,
  };
};

module.exports = Object.assign(configureRealtimeSocket, {
  isUserOnline,
  onlineUsers,
  sanitizeDeviceId,
  ownerDeviceFor,
  computeDurationSeconds,
  buildCallRecord,
  addParticipantToRoom,
  removeParticipantFromRoom,
  transferCallHost,
  validateCallRoomParticipantAccess,
  buildCallRoomEvent,
  normalizeRoomParticipants,
  MULTI_PARTY_CALL_LIMIT,
  CALL_RATE_LIMITS,
  CALL_DISCONNECT_GRACE_MS,
  MAX_SDP_LENGTH,
  MAX_ICE_CANDIDATE_LENGTH,
  consumeCallRateLimit,
  sanitizeSignalDescription,
  sanitizeIceCandidate,
  findBusyCall,
  isUserInCall,
  reserveCallUsers,
  releaseCallUsers,
  watchPresence,
  presenceWatchersFor,
  clearPresenceWatcher,
});
