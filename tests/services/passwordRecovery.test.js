const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const jwt = require('jsonwebtoken');

test('forgot password and incident notices share a version-bound reset link', async () => {
  const secret = 'test-only-recovery-key';
  const calls = [];
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../services/passwordRecovery'), 'utf8'), {
    module,
    process: { env: { JWT_SECRET: secret } },
    require(path) {
      if (path === 'jsonwebtoken') return jwt;
      if (path.endsWith('/frontendUrl')) return { getFrontendUrl: () => 'https://example.invalid' };
      if (path.endsWith('/emailService')) return { sendPasswordResetEmail: async (...args) => {
        calls.push(args);
        return { success: true, id: 'test-delivery' };
      } };
      throw new Error('Unexpected import');
    },
  });
  const user = { id: 42, token_version: 5, email: 'example@example.invalid' };
  assert.equal((await module.exports.sendPasswordRecovery(user)).id, 'test-delivery');
  await module.exports.sendPasswordRecovery(user, { securityNotice: true, verifyEmail: true });
  for (const [recipient, link] of calls) {
    assert.equal(recipient, user.email);
    const claims = jwt.verify(new URL(link).pathname.split('/').pop(), secret);
    assert.equal(claims.userId, user.id);
    assert.equal(claims.tv, user.token_version);
    assert.equal(claims.purpose, 'password-reset');
    assert.equal(claims.exp - claims.iat, 3600);
  }
  assert.equal(calls[0][2].verificationUrl, undefined);
  const verification = jwt.verify(new URL(calls[1][2].verificationUrl).searchParams.get('token'), secret);
  assert.equal(verification.email, user.email);
  assert.equal(verification.purpose, 'email-verification');
});

test('recovery mail fails closed on rejected and simulated delivery in production', async () => {
  const file = fs.readFileSync(require.resolve('../../config/utils/emailService'), 'utf8');
  const source = file.slice(file.indexOf('exports.sendPasswordResetEmail ='), file.indexOf('// Send application notification'));
  let delivery = { success: false };
  let sent;
  const context = { process: { env: { NODE_ENV: 'production' } }, esc: String, exports: {},
    logger: { error() {} }, sendEmail: async message => { sent = message; return delivery; } };
  vm.runInNewContext(source, context);
  const send = () => context.exports.sendPasswordResetEmail('test@example.invalid', 'https://example.invalid/reset',
    { securityNotice: true, verificationUrl: 'https://example.invalid/verify' });
  assert.equal((await send()).success, false);
  delivery = { success: true, simulated: true, id: 'simulation' };
  assert.equal((await send()).success, false);
  delivery = { success: true, id: 'actual-message-id' };
  assert.equal((await send()).id, 'actual-message-id');
  assert.match(sent.html, /ended your previous sign-ins/);
  assert.match(sent.html, /verify your new sign-in email/i);
});
