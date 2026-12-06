const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const secret = 'a'.repeat(64);
const { createMemoryRedis, createSharedRedis, selectRedis } = require('../../config/utils/redis');

test('fixed-window updates set expiry atomically and preserve the original deadline', async () => {
  let time = 0;
  const store = createMemoryRedis({ now: () => time });
  assert.deepEqual(await store.incrementWithExpiry('counter', 1000), { count: 1, ttl: 1000 });
  time = 750;
  assert.deepEqual(await store.incrementWithExpiry('counter', 1000), { count: 2, ttl: 250 });
  time = 1000;
  assert.deepEqual(await store.incrementWithExpiry('counter', 1000), { count: 1, ttl: 1000 });
  await assert.rejects(store.incrementWithExpiry('invalid', 0), /Invalid expiry/);
});

test('shared mode is explicit and never silently starts without its URL', () => {
  assert.throws(() => selectRedis({ SHARED_REDIS_ENABLED: 'true' }), /REDIS_URL/);
  assert.throws(() => createSharedRedis('https://localhost'), /Redis URL/);
  assert.equal(createMemoryRedis().shared, false);
});

test('shared adapter uses one expiring increment and prevents counter underflow', async () => {
  const calls = [];
  class FakeRedis {
    constructor(url, options) { this.options = options; calls.push([url, options.keyPrefix]); }
    on() {}
    async eval(script, count, key, ttl) {
      calls.push([script, count, key, ttl]);
      return script.includes('INCR') ? [2, 850] : 0;
    }
    disconnect() {}
  }
  const r = createSharedRedis('redis://127.0.0.1:6379', { Redis: FakeRedis, prefix: 'test:', secret });
  assert.equal(r.shared, true);
  assert.deepEqual(await r.incrementWithExpiry('login', 1000), { count: 2, ttl: 850 });
  assert.equal(calls[1][1], 1);
  assert.match(calls[1][0], /PEXPIRE/);
  assert.notEqual(calls[1][2], 'login');
  assert.equal(await r.decr('missing'), 0);
  await r.quit();
});

const isolatedUrl = process.env.CAPACITY_TEST_REDIS_URL;
test('two independent clients share OTP state and 100 simultaneous expiring increments', { skip: !isolatedUrl }, async () => {
  const url = new URL(isolatedUrl);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'Only a loopback isolated test Redis is allowed');
  assert.notEqual(url.port || '6379', '6379', 'The isolated test must not use the default Redis port');
  const prefix = 'rentalhub:capacity-test:' + crypto.randomUUID() + ':';
  const a = createSharedRedis(isolatedUrl, { prefix, secret });
  const b = createSharedRedis(isolatedUrl, { prefix, secret });
  try {
    assert.equal(await a.ping(), 'PONG');
    await a.set('otp', 'synthetic', 'EX', 10);
    const raw = new (require('ioredis'))(isolatedUrl);
    try {
      const keys = await raw.keys(prefix + '*');
      assert.equal(keys.length, 1);
      assert.ok(!keys[0].includes('otp'));
      assert.match(await raw.get(keys[0]), /^v1:/);
      assert.ok(!(await raw.get(keys[0])).includes('synthetic'));
    } finally { raw.disconnect(); }
    assert.equal(await b.get('otp'), 'synthetic');
    await b.del('otp');
    assert.equal(await a.get('otp'), null);
    const results = await Promise.all(Array.from({ length: 100 }, (_, i) => (i % 2 ? a : b).incrementWithExpiry('counter', 2000)));
    assert.deepEqual(results.map(r => r.count).sort((x, y) => x - y), Array.from({ length: 100 }, (_, i) => i + 1));
    assert.ok(results.every(r => r.ttl > 0 && r.ttl <= 2000));
    await new Promise(resolve => setTimeout(resolve, 2100));
    assert.deepEqual(await a.incrementWithExpiry('counter', 2000), { count: 1, ttl: 2000 });
    assert.equal(await b.decr('missing'), 0);
    assert.equal(await a.get('missing'), null);
  } finally {
    await a.del('counter');
    await a.del('otp');
    await Promise.all([a.quit(), b.quit()]);
  }
});
