const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const unread = require('../config/utils/unreadActivityService');
const { createBridge } = require('../services/callStateBridge');
const { EventEmitter } = require('node:events');

test('a newly received message contributes once to both total and message counts until read', async () => {
  const pg = new PGlite();
  try {
    await pg.exec("CREATE TABLE messages(sender_id int,receiver_id int,is_read boolean); CREATE TABLE notifications(user_id int,type text,is_read boolean); INSERT INTO notifications VALUES (2,'general',false),(3,'general',false); INSERT INTO messages VALUES (1,2,false),(2,1,false),(1,3,false)");
    const before = await unread.getUnreadActivityCount(2,pg);
    assert.equal(before.total,2);
    assert.equal(before.unreadMessages,1);
    await pg.query('UPDATE messages SET is_read=TRUE WHERE receiver_id=$1 AND sender_id=$2',[2,1]);
    const after = await unread.getUnreadActivityCount(2,pg);
    assert.equal(after.total,1);
    assert.equal(after.unreadMessages,0);
    assert.equal((await unread.getUnreadActivityCount(3,pg)).unreadMessages,1);
  } finally { await pg.close(); }
});

test('unread invalidation is private to its recipient and crosses application workers without message content', async () => {
  const calls = [], local = [], remote = [];
  const q = {query: async (sql,params)=>calls.push([sql,params])};
  const connection = new EventEmitter();
  connection.query = async sql => calls.push([sql]);
  connection.release = () => {};
  const bridge = createBridge({db:{connect:async()=>connection},emit:(...args)=>remote.push(args)});
  try {
    await bridge.start();
    await unread.publishUnreadActivityChanged(42,q,(...args)=>local.push(args));
    await unread.publishUnreadActivityChanged('invalid',q,(...args)=>local.push(args));
    assert.deepEqual(local,[[42,'unread:changed',{}]]);
    assert.ok(calls.some(([sql,params])=>sql.includes("pg_notify('rentalhub_unread_activity'")&&params[0]==='42'));
    connection.emit('notification',{channel:'rentalhub_unread_activity',payload:'42'});
    connection.emit('notification',{channel:'rentalhub_unread_activity',payload:'invalid'});
    assert.deepEqual(remote,[[42,'unread:changed',{}]]);
  } finally { await bridge.stop(); }
});
