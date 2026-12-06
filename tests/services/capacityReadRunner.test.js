const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTarget, runCapacityTest } = require('../../scripts/runCapacityReadTest');

test('capacity runner rejects production, remote hosts and the normal local backend port', () => {
  for (const url of ['https://rentalhub.com.ng', 'http://185.215.167.14:5501', 'http://127.0.0.1:5000', 'http://127.0.0.1:5501/api']) {
    assert.throws(() => validateTarget(url));
  }
  assert.equal(validateTarget('http://127.0.0.1:5501'), 'http://127.0.0.1:5501');
});

test('capacity runner refuses to send load requests unless the isolated marker is present', async () => {
  let calls = 0;
  await assert.rejects(runCapacityTest({ baseUrl: 'http://127.0.0.1:5501', requests: 10, fetcher: async () => {
    calls++;
    return new Response('healthy');
  } }), /isolated capacity-test instance/);
  assert.equal(calls, 1);
});

test('capacity runner reports errors and percentiles using synthetic read-only responses', async () => {
  const routes = [];
  const report = await runCapacityTest({ baseUrl: 'http://127.0.0.1:5501', requests: 30, concurrency: 3, fetcher: async url => {
    const route = new URL(url).pathname;
    routes.push(route);
    if (route === '/api/health') return new Response('healthy', { headers: { 'X-RentalHub-Isolated-Capacity': 'true' } });
    return new Response('{"success":true}');
  } });
  assert.equal(report.requests, 30);
  assert.equal(report.errors, 0);
  assert.equal(report.statuses[200], 30);
  assert.equal(routes.length, 31);
  assert.ok(report.latencyMs.p95 >= report.latencyMs.p50);
  assert.ok(routes.every(route => route.startsWith('/api/')));
});
