'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const guard = require('../../config/utils/ssrfGuard');

test('blocks private, loopback, metadata and mapped IPs', () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.1.1', '192.168.1.1', '169.254.169.254',
    '100.64.1.1', '0.0.0.0', '::1', 'fe80::1', 'fd00:ec2::254', '::ffff:127.0.0.1', '224.0.0.1']) {
    assert.equal(guard.isPublicIp(ip), false, ip);
  }
  assert.equal(guard.isPublicIp('8.8.8.8'), true);
  assert.equal(guard.isPublicIp('2606:4700:4700::1111'), true);
});

test('allowlist: provider hosts pass, arbitrary hosts blocked unless opted in', () => {
  assert.ok(guard.assertSafeUrl('https://api.paystack.co/bank'));
  assert.ok(guard.assertSafeUrl('https://res.cloudinary.com/x/y.jpg'));
  assert.throws(() => guard.assertSafeUrl('https://evil.example.com/'), /not allowlisted/);
  assert.ok(guard.assertSafeUrl('https://photos.example.com/a.jpg', { allowPublicHost: true }));
});

test('blocks metadata IP, localhost, credentials, odd ports and schemes', () => {
  for (const url of [
    'http://169.254.169.254/latest/meta-data/',
    'http://localhost/admin',
    'https://user:pass@api.paystack.co/',
    'https://api.paystack.co:8443/',
    'file:///etc/passwd',
    'gopher://api.paystack.co/',
    'http://[::ffff:127.0.0.1]/',
  ]) {
    assert.throws(() => guard.assertSafeUrl(url, { allowPublicHost: true }), /SSRF|not allowed|not public|credentials|scheme|port/i, url);
  }
});

test('pinned lookup rejects private IP literals without DNS', async () => {
  await assert.rejects(
    new Promise((resolve, reject) => guard.pinnedLookup('169.254.169.254', {}, (err) => (err ? reject(err) : resolve()))),
    /not public/,
  );
});

test('guarded client blocks SSRF before any request is made', async () => {
  await assert.rejects(guard.get('http://169.254.169.254/latest/meta-data/'), /not public/);
  await assert.rejects(guard.post('https://evil.example.com/hook', {}), /not allowlisted/);
});
