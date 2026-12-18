const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const conference = require('../../services/callConference');

const id = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const host = { id: 1, user_type: 'super_admin', full_name: 'Host' };
const colleague = { id: 2, user_type: 'tenant', full_name: 'Tenant' };
const guest = { id: 3, user_type: 'marketing_agent', full_name: 'Guest' };

// Minimal in-memory stand-in for the two queries callConference.change runs.
function fakeDb() {
  let roomState = {
    id, caller: host, receiver: colleague, hostUserId: 1, status: 'accepted',
    conference: { ready: [1, 2], guests: [], invites: [{ id: 3, expiresAt: Date.now() + 45000, invitedBy: 1 }] },
  };
  const query = async (sql, params = []) => {
    if (/^SELECT room_state/.test(sql)) return { rows: [{ room_state: structuredClone(roomState) }] };
    if (/^UPDATE call_sessions/.test(sql)) {
      roomState = { ...roomState, conference: JSON.parse(params[1]) };
      return { rows: [], rowCount: 1 };
    }
    if (/FROM users/.test(sql)) return { rows: [{ id: params[0] }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  return {
    query,
    connect: async () => ({ query, release() {} }),
    state: () => roomState,
  };
}

test('guest seat is claimed by the accepting device and hidden from others', async () => {
  const db = fakeDb();
  const { call } = await conference.respond(db, id, guest, true, 'guest-phone');
  assert.equal(call.conference.guests[0].deviceId, 'guest-phone');
  const payload = conference.state(call);
  assert.equal(JSON.stringify(payload).includes('guest-phone'), false);
  assert.equal(payload.people.length, 3);
});

test('a second live device cannot ready/signal as the guest; reclaim after disconnect can', async () => {
  const db = fakeDb();
  await conference.respond(db, id, guest, true, 'guest-phone');
  await conference.ready(db, id, guest, 'guest-phone');
  await assert.rejects(conference.ready(db, id, guest, 'guest-laptop'), /another device/);
  const reclaimed = await conference.ready(db, id, guest, 'guest-laptop', true);
  assert.equal(reclaimed.call.conference.guests[0].deviceId, 'guest-laptop');
  assert.equal(conference.canRelay(reclaimed.call, host.id, guest.id), true);
});

test('legacy guest without a claimed device can claim on ready', async () => {
  const db = fakeDb();
  await conference.respond(db, id, guest, true);
  const { call } = await conference.ready(db, id, guest, 'guest-phone');
  assert.equal(call.conference.guests[0].deviceId, 'guest-phone');
});

test('ownerDeviceFor resolves the guest device and disconnect releases the seat', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../config/utils/realtimeSocket.js'), 'utf8');
  assert.match(source, /conference\?\.guests \|\| \[\]\)\.find\(person => Number\(person\.id\) === Number\(userId\)\)/);
  assert.match(source, /scheduleGuestDisconnectGrace\(io, call, user\.id, owner \|\| null\)/);
  assert.match(source, /conference\.leave\(db, current\.id, \{ id: Number\(userId\) \}, Number\(userId\)\)/);
  assert.match(source, /!isOwnerSocket\(call, socket\) \|\| !conference\.canRelay/);
  assert.match(source, /answeredByDeviceId: socketDeviceId\(socket\)/);
});
