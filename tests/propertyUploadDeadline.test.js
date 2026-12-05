const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('only listing media POSTs receive extended deadlines; timer clears on disconnect', () => {
  const timers = [];
  const cleared = [];
  const code = source.slice(source.indexOf('const requestTimeout ='), source.indexOf('app.use(requestTimeout('));
  const middleware = vm.runInNewContext(`${code}\nrequestTimeout(30000)`, {
    setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; },
    clearTimeout: id => cleared.push(id),
  });
  for (const [method, pathname, expected] of [
    ['POST', '/api/properties', 240000],
    ['POST', '/api/properties/12/clips', 240000],
    ['POST', '/api/properties/12/photos', 240000],
    ['POST', '/api/properties/damage-analysis', 90000],
    ['POST', '/api/properties/12/damage-report', 90000],
    ['GET', '/api/properties', 30000],
    ['POST', '/api/properties/12/review', 30000],
    ['POST', '/api/auth/login', 30000],
  ]) {
    const res = new EventEmitter();
    middleware({ method, path: pathname }, res, () => {});
    assert.equal(timers.at(-1).delay, expected);
    res.emit('close');
    assert.equal(cleared.at(-1), timers.length);
  }
});

test('route limiter does not charge a request twice or share buckets between services', () => {
  const charges = [];
  const code = source.slice(source.indexOf('const buildRouteLimiter ='), source.indexOf('const adminLimiter ='));
  const { build, match } = vm.runInNewContext(`${code}\n({build: buildRouteLimiter, match: limitMatchingPaths})`, {
    rateLimit: options => (req, _res, next) => { charges.push(options.keyGenerator(req)); next(); },
  });
  const limit = build(500);
  const req = { baseUrl: '/api/notifications', ip: '192.0.2.1', path: '/unread/activity' };
  limit(req, {}, () => {});
  limit(req, {}, () => {});
  limit({ baseUrl: '/api/messages', ip: req.ip }, {}, () => {});
  match(/^\/rent-stats\/?$/i, limit)({ baseUrl: '/api', path: '/notifications/unread/count', ip: req.ip }, {}, () => {});
  assert.deepEqual(charges, ['/api/notifications:192.0.2.1', '/api/messages:192.0.2.1']);
  match(/^\/rent-stats\/?$/i, limit)({ baseUrl: '/api', path: '/rent-stats', ip: req.ip }, {}, () => {});
  assert.equal(charges.length, 3);
});
