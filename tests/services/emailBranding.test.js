const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const branding = require('../../config/utils/emailBranding');
const { buildCampaignEmail } = require('../../config/utils/emailTemplates');

test('official emails have one Amana header and readable text with the original links', () => {
  const source = '<!DOCTYPE html><html><head><title>Old title</title><style>.receipt{color:#111}</style></head><body><p>Receipt</p><a href="https://rentalhub.com.ng/reset-password/test-only">Choose a password</a></body></html>';
  const html = branding.renderBrandedEmail(source, { title: 'Reset & verify' });
  assert.equal((html.match(/<html\b/g) || []).length, 1);
  assert.match(html, /Reset &amp; verify/);
  assert.match(html, /Amana RentalHub NG/);
  assert.match(html, /whatsapp-support-logo\.png/);
  assert.match(html, /\.receipt\{color:#111\}/);
  assert.doesNotMatch(html, /Unsubscribe from promotional emails|flagship-16x9/);
  assert.match(branding.emailPlainText(source), /Choose a password \(https:\/\/rentalhub\.com\.ng\/reset-password\/test-only\)/);
});

test('promotions have a default flyer, preserve custom artwork and always carry an unsubscribe path', () => {
  const token = 'a'.repeat(48);
  const defaultMessage = buildCampaignEmail({ subject: 'Featured homes', html: '<p>Explore this week.</p>', unsubscribeToken: token });
  assert.match(defaultMessage.html, /flagship-16x9\.jpg/);
  assert.match(defaultMessage.html, /Explore homes/);
  const custom = buildCampaignEmail({ subject: '<Watch>', html: '<html><body><img src="https://rentalhub.com.ng/flyer.png" alt="Event flyer"></body></html>', unsubscribeToken: token });
  assert.match(custom.html, /flyer\.png/);
  assert.doesNotMatch(custom.html, /flagship-16x9/);
  assert.equal(new URL(custom.unsubscribeOneClickUrl).pathname,'/api/email-marketing/unsubscribe');
  const html = branding.renderBrandedEmail(custom.html, { unsubscribeUrl: custom.unsubscribeUrl });
  assert.match(html, /Unsubscribe from promotional emails/);
  assert.match(branding.emailPlainText(custom.html, { unsubscribeUrl: custom.unsubscribeUrl }), /Unsubscribe: https:\/\/rentalhub/);
});

test('mailer sends the canonical display name, files, both message formats and campaign headers', async () => {
  const source = fs.readFileSync(require.resolve('../../config/utils/mailer'), 'utf8');
  const module = { exports: {} };
  const sent = [];
  vm.runInNewContext(source, {
    module, exports: module.exports, setTimeout, clearTimeout,
    process: { env: { RESEND_API_KEY: 'not-a-real-key', EMAIL_FROM: 'Amana RentalHub NG <support@rentalhub.com.ng>', EMAIL_TIMEOUT_MS: '20' } },
    require(name) {
      if (name === './logger') return { info() {}, warn() {}, error() {} };
      if (name === './emailBranding') return branding;
      if (name === './receiptFormat') return require('../../config/utils/receiptFormat');
      if (name === 'resend') return { Resend: class { emails = { send: async payload => { sent.push(payload); return { data: { id: 'mock' } }; } }; } };
      return require(name);
    },
  });
  const link = 'https://rentalhub.com.ng/api/email-marketing/unsubscribe?token=example';
  const attachments = [{ filename: 'receipt.pdf', content: 'test data' }];
  await module.exports.sendEmail({ to: 'example@example.com', subject: 'Receipt', html: '<p>₦5,000</p>', attachments });
  await module.exports.sendEmail({ to: 'example@example.com', subject: 'News', html: '<p>New listings</p>', unsubscribeUrl: link, unsubscribeOneClickUrl: link });
  assert.equal(sent[0].from, 'Amana RentalHub NG <support@rentalhub.com.ng>');
  assert.equal(sent[0].attachments, attachments);
  assert.match(sent[0].text, /₦5,000/);
  assert.equal(sent[0].headers, undefined);
  assert.equal(sent[1].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(sent[1].html, /Unsubscribe from promotional emails/);
});
