const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// realtimeSocket pulls the DB pool at require time; stub it like
// propertyProtectionSecurity.test.js does so helpers load without a database.
const Module = require('node:module');
const originalLoad = Module._load;
Module._load = function (name, parent, isMain) {
  if (name.includes('middleware/database') || name === './database') {
    return { query: async () => { throw new Error('no database in unit test'); } };
  }
  return originalLoad.apply(this, arguments);
};
let socket;
try {
  socket = require('../../config/utils/realtimeSocket');
} finally {
  Module._load = originalLoad;
}

test('rate limit allows up to the limit then blocks with retry-after', () => {
  const key = `test:${Date.now()}:${Math.random()}`;
  assert.equal(socket.consumeCallRateLimit(key, 3, 60000, 1000).allowed, true);
  assert.equal(socket.consumeCallRateLimit(key, 3, 60000, 1000).allowed, true);
  assert.equal(socket.consumeCallRateLimit(key, 3, 60000, 1000).allowed, true);
  const blocked = socket.consumeCallRateLimit(key, 3, 60000, 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 60000);
  assert.equal(socket.consumeCallRateLimit(key, 3, 60000, 61001).allowed, true);
});

test('SDP descriptions are type-checked, capped and stripped to type+sdp', () => {
  assert.deepEqual(
    socket.sanitizeSignalDescription({ type: 'offer', sdp: 'v=0', extra: 'x' }, 'offer'),
    { type: 'offer', sdp: 'v=0' }
  );
  assert.equal(socket.sanitizeSignalDescription({ type: 'answer', sdp: 'v=0' }, 'offer'), null);
  assert.equal(socket.sanitizeSignalDescription({ type: 'offer', sdp: '' }, 'offer'), null);
  assert.equal(socket.sanitizeSignalDescription(
    { type: 'offer', sdp: 'x'.repeat(socket.MAX_SDP_LENGTH + 1) }, 'offer'), null);
  assert.equal(socket.sanitizeSignalDescription('offer', 'offer'), null);
  assert.equal(socket.sanitizeSignalDescription(null, 'offer'), null);
});

test('ICE candidates are capped and stripped to relayable fields', () => {
  assert.deepEqual(
    socket.sanitizeIceCandidate({
      candidate: 'candidate:1 1 udp 1 192.0.2.1 9 typ host',
      sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'abcd', evil: 'drop-me',
    }),
    {
      candidate: 'candidate:1 1 udp 1 192.0.2.1 9 typ host',
      sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'abcd',
    }
  );
  assert.equal(socket.sanitizeIceCandidate(
    { candidate: 'x'.repeat(socket.MAX_ICE_CANDIDATE_LENGTH + 1) }), null);
  assert.equal(socket.sanitizeIceCandidate({ candidate: 'c', sdpMLineIndex: 999 }), null);
  assert.equal(socket.sanitizeIceCandidate({ candidate: 42 }), null);
  assert.equal(socket.sanitizeIceCandidate(null), null);
});

test('busy guard covers caller, receiver and conference guests/invites', () => {
  const calls = [
    { id: 'a', status: 'accepted', caller: { id: 1 }, receiver: { id: 2 } },
    { id: 'b', status: 'ringing', caller: { id: 3 }, receiver: { id: 4 },
      conference: { guests: [{ id: 5 }], invites: [{ id: 6, expiresAt: Date.now() + 10000 }] } },
    { id: 'c', status: 'ended', caller: { id: 7 }, receiver: { id: 8 } },
  ];
  assert.equal(socket.findBusyCall(calls, 1).id, 'a');
  assert.equal(socket.findBusyCall(calls, 2).id, 'a');
  assert.equal(socket.findBusyCall(calls, 5).id, 'b');
  assert.equal(socket.findBusyCall(calls, 6).id, 'b');
  assert.equal(socket.findBusyCall(calls, 7), null);
  assert.equal(socket.findBusyCall(calls, 1, 'a'), null);
});

test('invite reservations are atomic per user and releasable', () => {
  assert.equal(socket.reserveCallUsers([910001, 910002]), true);
  assert.equal(socket.reserveCallUsers([910003, 910002]), false);
  socket.releaseCallUsers([910001, 910002]);
  assert.equal(socket.reserveCallUsers([910003, 910002]), true);
  socket.releaseCallUsers([910003, 910002]);
});

test('presence watchers only receive updates for people they checked', () => {
  socket.watchPresence(920001, [920002, 920003]);
  assert.deepEqual(socket.presenceWatchersFor(920002), ['920001']);
  assert.deepEqual(socket.presenceWatchersFor(920004), []);
  socket.clearPresenceWatcher(920001);
  assert.deepEqual(socket.presenceWatchersFor(920002), []);
});

test('server never trusts a client property title or broadcasts all presence', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../../config/utils/realtimeSocket.js'), 'utf8');
  assert.equal(source.includes('payload.propertyTitle'), false);
  assert.equal(source.includes('getOnlineUsersPayload'), false);
  assert.equal(source.includes("socket.broadcast.emit('presence:"), false);
  assert.match(source, /SELECT landlord_id, title FROM properties/);
  assert.match(source, /call:peer-disconnected/);
  assert.match(source, /call:peer-reconnected/);
});
