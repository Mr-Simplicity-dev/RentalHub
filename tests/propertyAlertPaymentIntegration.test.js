const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const db = require('../config/middleware/database');
const service = require('../config/utils/propertyAlertService');

test('property request payment saves consent and creates only one review request on repeated completion', async () => {
  const pg = new PGlite();
  const originalQuery = db.query;
  const originalConnect = db.connect;
  try {
    await pg.exec('CREATE TABLE users (id INTEGER PRIMARY KEY); CREATE TABLE states (id INTEGER PRIMARY KEY); CREATE TABLE properties (id INTEGER PRIMARY KEY);');
    db.query = (sql, params) => params ? pg.query(sql, params) : pg.exec(sql);
    db.connect = async () => ({ query: (sql, params) => pg.query(sql, params), release() {} });
    const payload = { full_name: 'Test applicant', email: 'applicant@example.test', phone: '+2348000000000', property_type: 'house', amount: 5000, transaction_reference: 'ARH_ALERT_TEST', whatsapp_opt_in: true };
    const payment = await service.createTenantAlertPayment(payload);
    assert.equal(payment.transaction_reference, payload.transaction_reference);
    assert.equal(payment.whatsapp_opt_in, true);
    assert.ok(payment.whatsapp_consented_at);
    await assert.rejects(() => service.createTenantAlertFromPayment(payment), /not completed/);
    const transaction = { status: 'success', reference: payment.transaction_reference, currency: 'NGN', amount: 500000, customer: { email: payload.email } };
    for (const bad of [{ amount: 499999 }, { currency: 'USD' }, { reference: 'wrong' }, { customer: { email: 'other@example.test' } }]) {
      await assert.rejects(() => service.completeVerifiedTenantAlertPayment(payment.transaction_reference, { ...transaction, ...bad }), /do not match/);
    }
    assert.equal((await service.getTenantAlertPaymentByReference(payment.transaction_reference)).payment_status, 'pending');
    const first = await service.completeVerifiedTenantAlertPayment(payment.transaction_reference, transaction);
    const second = await service.completeVerifiedTenantAlertPayment(payment.transaction_reference, transaction);
    assert.equal(first.id, second.id);
    assert.equal(first.workflow_status, 'pending_support_review');
    assert.equal(first.is_active, false);
    assert.equal(first.whatsapp_opt_in, true);
    const count = await pg.query('SELECT COUNT(*)::int AS count FROM tenant_property_alerts');
    assert.equal(count.rows[0].count, 1);
  } finally {
    db.query = originalQuery;
    db.connect = originalConnect;
    await pg.close();
  }
});
