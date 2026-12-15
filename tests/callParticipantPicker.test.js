const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { allowedTarget, listParticipants, canHostParticipantPicker } = require('../services/callParticipantPicker');
const conference = require('../services/callConference');
const { conferencePeerIds, createConferencePeers } = require('../client/src/utils/callConferencePeers.cjs');

const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const actor = (id, user_type, full_name) => ({ id, user_type, full_name, is_active: true });
const host = actor(1, 'recruitment_admin', 'National Recruitment');
const colleague = actor(2, 'marketing_agent', 'First Agent');
const guest = actor(3, 'marketing_agent', 'New Agent');
const outside = actor(4, 'state_support_admin', 'Support Admin');
const call = { id, caller: host, receiver: colleague, hostUserId: 1, status: 'accepted' };
const propertyAccess = async ({ targetUserId }) => ({ allowed: targetUserId === guest.id });

test('only the national host can find eligible people and account details are not shared', async () => {
  const db = { query: async (sql, params) => {
    assert.match(sql, /strpos/);
    assert.deepEqual(params[0], [1, 2]);
    assert.ok(params[1].includes('marketing_agent'));
    assert.equal(params[2], 'Agent');
    return { rows: [{ ...guest, email: 'private@example.test', phone: '+123456789' }, outside] };
  } };
  const result = await listParticipants({ db, actor: host, call, search: ' Agent ' });
  assert.deepEqual(result.people, [{ id: guest.id, name: guest.full_name, role: 'Marketing Agent' }]);
  assert.equal((await listParticipants({ db, actor: colleague, call })).allowed, false);
  assert.equal((await listParticipants({ db, actor: actor(8, 'super_admin'), call })).allowed, false);
  assert.equal(await allowedTarget({ db, actor: host, call, target: outside }), false);
  assert.equal(await allowedTarget({ db, actor: host, call, target: { ...guest, account_suspended_at: new Date() } }), false);
  assert.equal(await allowedTarget({ db, actor: host, call: { ...call, propertyId: 50 }, target: guest, propertyAccess }), true);
  assert.equal(await allowedTarget({ db, actor: host, call: { ...call, propertyId: 50 }, target: { ...guest, id: 5 }, propertyAccess }), false);
  assert.equal(await allowedTarget({ db, actor: host, call: { ...call, disputeId: 55 }, target: guest,
    caseAccess: async () => { throw Object.assign(new Error(), { status: 403 }); } }), false);
  for (const role of ['super_admin','recruitment_admin','super_support_admin','super_financial_admin','financial_admin',
    'super_lawyer','super_fumigation_admin','super_transportation_admin']) assert.equal(canHostParticipantPicker(actor(8, role)), true, role);
  for (const role of ['tenant','landlord','zonal_admin','state_admin','lga_admin']) assert.equal(canHostParticipantPicker(actor(8, role)), false, role);
});

test('conference invitations require upgraded participants, consent and scoped media', async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`CREATE TABLE users(id int PRIMARY KEY, is_active boolean DEFAULT true,
    deleted_at timestamp, account_suspended_at timestamp, account_suspended_reason text);
    CREATE TABLE call_sessions(id uuid PRIMARY KEY,status text,room_state jsonb);
    INSERT INTO users(id) VALUES(1),(2),(3),(4);`);
  await pg.query("INSERT INTO call_sessions VALUES($1,'accepted',$2)", [id, JSON.stringify(call)]);
  const query = async (sql, values) => {
    const result = await pg.query(sql, values);
    return { ...result, rowCount: result.rows.length || result.affectedRows };
  };
  const db = { query, connect: async () => ({ query, release() {} }) };
  await assert.rejects(conference.invite(db, id, host, guest), /updated app/);
  await conference.ready(db, id, host);
  await conference.ready(db, id, colleague);
  const invited = await conference.invite(db, id, host, guest);
  assert.equal(conference.canRelay(invited.call, host.id, guest.id), false);
  await assert.rejects(conference.respond(db, id, outside, true), /expired/);
  await conference.respond(db, id, guest, false);
  await assert.rejects(conference.respond(db, id, guest, true), /expired/);
  await conference.invite(db, id, host, guest);
  const accepted = await conference.respond(db, id, guest, true);
  assert.equal(conference.canRelay(accepted.call, host.id, guest.id), false);
  const joined = await conference.ready(db, id, guest);
  assert.equal(conference.canRelay(joined.call, host.id, guest.id), true);
  assert.equal(conference.canRelay(joined.call, guest.id, colleague.id), true);
  assert.equal(conference.canRelay(joined.call, host.id, colleague.id), false);
  assert.deepEqual(conferencePeerIds(conference.state(joined.call), guest.id), [host.id, colleague.id]);
  assert.deepEqual(conferencePeerIds(conference.state(joined.call), host.id), [guest.id]);
  const removed = await conference.leave(db, id, host, guest.id);
  assert.equal(conference.canRelay(removed.call, guest.id, colleague.id), false);
});

test('additional peers negotiate without replacing the original connection and release on removal', async () => {
  class Peer {
    constructor() { this.transceivers = []; }
    addTransceiver(kind) {
      this.transceivers.push({ direction: 'sendrecv', receiver: { track: { kind } },
        sender: { async replaceTrack(track) { this.track = track; } } });
    }
    getTransceivers() { return this.transceivers; }
    async createOffer() { return { type: 'offer', sdp: 'test offer' }; }
    async createAnswer() { return { type: 'answer', sdp: 'test answer' }; }
    async setLocalDescription(description) { this.localDescription = description; }
    async setRemoteDescription(description) {
      this.remoteDescription = description;
      if (description.type === 'offer') { this.addTransceiver('audio'); this.addTransceiver('video'); }
    }
    async addIceCandidate() {}
    close() { this.closed = true; }
  }
  class Stream { getTracks() { return []; } }
  const sent = [];
  const create = () => createConferencePeers({ Peer, Stream, configuration: {},
    send: payload => sent.push(payload), tracks: () => ({ audio: { id: 'mic' } }), publish() {} });
  const primary = create();
  const extra = create();
  await primary.sync([3], 1);
  const offer = sent.shift();
  assert.equal(offer.target, 3);
  assert.equal(offer.description.type, 'offer');
  await extra.signal(1, offer);
  const answer = sent.shift();
  assert.equal(answer.target, 1);
  assert.equal(answer.description.type, 'answer');
  await primary.signal(3, answer);
  await primary.sync([], 1);
  extra.close();
});

test('an open, unexpired conference invitation is recovered only by its intended recipient', async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec('CREATE TABLE call_sessions (id UUID PRIMARY KEY, status TEXT, room_state JSONB)');
  const now = Date.now();
  const entry = { id: guest.id, expiresAt: now + 45_000, invitedBy: host.id };
  const saved = { ...call, conference: { ready: [host.id, colleague.id], guests: [], invites: [entry] } };
  await pg.query('INSERT INTO call_sessions VALUES ($1, $2, $3)', [id, 'accepted', JSON.stringify(saved)]);
  assert.deepEqual(await conference.findPending(pg, guest.id), { call: saved, entry });
  assert.equal(await conference.findPending(pg, outside.id), null);

  const save = (status, invites) => pg.query(
    'UPDATE call_sessions SET status=$1, room_state=$2 WHERE id=$3',
    [status, JSON.stringify({ ...saved, conference: { ...saved.conference, invites } }), id]
  );
  await save('accepted', [{ ...entry, expiresAt: now - 1 }]);
  assert.equal(await conference.findPending(pg, guest.id), null);
  await save('accepted', [{ ...entry, invitedBy: colleague.id }]);
  assert.equal(await conference.findPending(pg, guest.id), null);
  await save('ended', [entry]);
  assert.equal(await conference.findPending(pg, guest.id), null);
});
