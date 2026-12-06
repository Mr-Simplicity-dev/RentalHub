const { performance } = require('node:perf_hooks');

const ROUTES = ['/api/properties/browse?page=1&limit=20', '/api/properties/featured?limit=10', '/api/properties/search?page=1&limit=20'];

function validateTarget(raw) {
  const target = new URL(raw);
  const port = Number(target.port || 80);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' ||
      target.username || target.password || target.pathname !== '/' || target.search || target.hash ||
      port < 1024 || port === 5000) {
    throw new Error('Capacity tests require a dedicated loopback HTTP test server on a non-production port.');
  }
  return target.origin;
}

function percentile(list, fraction) {
  if (!list.length) return null;
  return Number(list[Math.min(list.length - 1, Math.ceil(list.length * fraction) - 1)].toFixed(2));
}

async function runCapacityTest({ baseUrl, requests = 1000, concurrency = 10, fetcher = fetch }) {
  const origin = validateTarget(baseUrl);
  if (!Number.isSafeInteger(requests) || requests < 1 || requests > 100000 ||
      !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 100) {
    throw Error('Use 1-100000 requests and concurrency between 1 and 100.');
  }
  const health = await fetcher(origin + '/api/health', { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!health.ok || health.headers.get('x-rentalhub-isolated-capacity') !== 'true') {
    throw Error('Target did not prove that it is an isolated capacity-test instance. No load requests were sent.');
  }
  let next = 0, errors = 0;
  const latencies = [], statuses = {};
  const began = performance.now();
  async function worker() {
    while (next < requests) {
      const id = next++, start = performance.now();
      try {
        const response = await fetcher(origin + ROUTES[id % ROUTES.length], { redirect: 'error', signal: AbortSignal.timeout(10000) });
        await response.arrayBuffer();
        statuses[response.status] = (statuses[response.status] || 0) + 1;
        if (!response.ok) errors++;
      } catch {
        errors++;
        statuses.network_error = (statuses.network_error || 0) + 1;
      } finally {
        latencies.push(performance.now() - start);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, worker));
  const seconds = (performance.now() - began) / 1000;
  latencies.sort((a, b) => a - b);
  return {
    requests, concurrency, errors, statuses,
    seconds: Number(seconds.toFixed(2)),
    requestsPerSecond: Number((requests / Math.max(seconds, 0.001)).toFixed(2)),
    latencyMs: { p50: percentile(latencies, 0.50), p95: percentile(latencies, 0.95), p99: percentile(latencies, 0.99) },
  };
}

if (require.main === module) {
  const [baseUrl, count, workers] = process.argv.slice(2);
  runCapacityTest({ baseUrl, requests: count ? Number(count) : 1000, concurrency: workers ? Number(workers) : 10 })
    .then(result => { console.log(JSON.stringify(result, null, 2)); if (result.errors) process.exitCode = 1; })
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { validateTarget, runCapacityTest };
