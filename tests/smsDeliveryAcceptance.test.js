const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');

function load(relative, names, env = {}, mocks = {}) {
  const filename = require.resolve(relative);
  const source = fs.readFileSync(filename, 'utf8');
  const box = { Buffer, process: { env }, console, URLSearchParams, exports: {} };
  box.module = { exports: box.exports };
  box.require = name => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    return require(name);
  };
  vm.runInNewContext(source + '\nglobalThis.helpers = {' + names.join(',') + '};', box, { filename });
  return box.helpers;
}

function termiiRoutes(env) {
  return load('../routes/smsDelivery', ['isWebhookAuthorized'], env, {
    '../config/utils/smsService': {},
    '../config/middleware/validateRequest': () => {},
  });
}

test('Termii webhook authenticates the exact request body and fails closed on tampering', () => {
  const { isWebhookAuthorized } = termiiRoutes({ TERMII_WEBHOOK_SECRET: 'test-provider-secret', SMS_WEBHOOK_SECRET: 'test-legacy-secret' });
  const rawBody = Buffer.from('{"status":"Delivered"}');
  const signature = crypto.createHmac('sha512', 'test-provider-secret').update(rawBody).digest('hex');
  const request = { params: { provider: 'termii' }, headers: { 'x-termii-signature': signature }, rawBody };
  assert.equal(isWebhookAuthorized(request), true);
  assert.equal(isWebhookAuthorized({ ...request, rawBody: Buffer.from('{"status":"Failed"}'), query: { token: 'test-legacy-secret' } }), false);
  assert.equal(isWebhookAuthorized({ ...request, rawBody: undefined }), false);
  assert.equal(isWebhookAuthorized({ params:{provider:'termii'}, headers:{}, query:{token:'test-legacy-secret'} }), false);
  assert.equal(isWebhookAuthorized({ params:{provider:'termii'}, headers:{} }), false);
});

function smsHelpers(data, requests = []) {
  return load('../config/utils/smsService', ['sendViaTermii','normalizeDeliveryStatus','extractProviderMessageId'], {
    TERMII_API_KEY:'test-key',TERMII_SENDER_ID:'TEST',
  }, {
    './logger': { info(){}, warn(){}, error(){} },
    '../middleware/database': {},
    axios: { post: async (_url, request) => { requests.push(request); return { data }; } },
  });
}

test('Termii acceptance needs an affirmative reply and a tracking reference', async () => {
  const accepted = await smsHelpers({code:'ok',message_id_str:'provider-message'}).sendViaTermii('2348000000000','test');
  assert.equal(accepted.success, true);
  assert.equal(accepted.messageId, 'provider-message');
  for (const data of [{}, {code:'ok'}, {code:'error',message_id:'existing'}]) {
    await assert.rejects(smsHelpers(data).sendViaTermii('2348000000000','test'));
  }
});

test('carrier submission and DND are distinct from delivery', () => {
  const { normalizeDeliveryStatus, extractProviderMessageId } = smsHelpers({});
  assert.equal(normalizeDeliveryStatus('Message Sent'), 'pending');
  assert.equal(normalizeDeliveryStatus('Message delivered to handset'), 'delivered');
  assert.equal(normalizeDeliveryStatus('DND Active on Phone Number'), 'failed');
  assert.equal(extractProviderMessageId('termii',{message_id_str:'12345678901234567890123',message_id:1}), '12345678901234567890123');
});

test('only Nigerian profile verification uses the dedicated transactional route', async () => {
  const requests = [];
  const { sendViaTermii } = smsHelpers({ code:'ok', message_id:'test-message' }, requests);
  await sendViaTermii('2348000000000','test',{ purpose:'verify_phone' });
  await sendViaTermii('2348000000000','test',{ purpose:'otp_verification' });
  await sendViaTermii('353851234567','test',{ purpose:'verify_phone' });
  assert.deepEqual(requests.map(request=>request.channel), ['dnd','generic','generic']);
});

test('profile send reports acceptance without exposing the code and rejects provider failure', async () => {
  const source = fs.readFileSync(require.resolve('../services/authService'),'utf8');
  const start = source.indexOf('exports.sendPhoneOTP =');
  const end = source.indexOf('// VERIFY PHONE OTP', start);
  assert.ok(start > -1 && end > start);
  for (const accepted of [false, true]) {
    const otp = [];
    const audit = [];
    const box = {
      exports:{}, Date,
      db:{ query: async () => ({ rows: [{ phone:'07000000000', phone_verified:false }] }) },
      sendVerificationCode: async (_phone,{purpose}) => {
        assert.equal(purpose,'verify_phone');
        return { success:accepted, code:123456 };
      },
      otpSet: async (...args) => otp.push(args),
      logOtpEvent: async entry => audit.push(entry),
    };
    vm.runInNewContext(source.slice(start,end),box);
    const res={code:200,status(code){this.code=code;return this},json(body){this.body=body;return this}};
    await box.exports.sendPhoneOTP({user:{id:12}},res);
    assert.equal(res.code,accepted?200:502);
    assert.equal(res.body.success,accepted);
    assert.equal(otp.length,accepted?1:0);
    assert.equal(audit[0].status,accepted?'sent':'failed');
    assert.ok(!JSON.stringify(res.body).includes('123456'));
    if (accepted) assert.match(res.body.message,/accepted/);
  }
});
