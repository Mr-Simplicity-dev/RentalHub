const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { applyVerifiedPayment, reconcilePayments, reconcilePropertyRequests, transactionMatches } = require('../services/paystackReconciliation');
const { checkSettlements, reviewStatus } = require('../services/paystackSettlementChecks');

const paidAt = new Date().toISOString();
const gateway = (reference, fields = {}) => ({
  reference, status: 'success', amount: 50000, currency: 'NGN', paid_at: paidAt,
  channel: 'card', authorization: { reusable: 'not persisted' }, ...fields,
});

async function fixture(t) {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, subscription_expires_at TIMESTAMP, subscription_active BOOL, updated_at TIMESTAMP);
    CREATE TABLE properties (id INTEGER PRIMARY KEY, landlord_id INTEGER, deleted_at TIMESTAMP, expires_at TIMESTAMP, featured_until TIMESTAMP);
    CREATE TABLE payments (id INTEGER PRIMARY KEY,user_id INTEGER,property_id INTEGER,payment_type TEXT, amount NUMERIC, currency TEXT,
      payment_method TEXT DEFAULT 'paystack',transaction_reference TEXT UNIQUE, payment_status TEXT, gateway_response JSONB,
      payment_channel TEXT,completed_at TIMESTAMP,created_at TIMESTAMP DEFAULT NOW()-INTERVAL '1 hour',
      listing_plan_id TEXT, listing_duration_days INTEGER, subscription_duration_days INTEGER);
    CREATE TABLE tenant_property_alert_payments (id SERIAL PRIMARY KEY, transaction_reference TEXT UNIQUE,
      payment_status TEXT, amount NUMERIC, currency TEXT, payment_method TEXT,
      created_alert_id INTEGER, created_at TIMESTAMP DEFAULT NOW()-INTERVAL '1 hour');
    CREATE TABLE wallet_transactions (payment_id INTEGER, type TEXT, source TEXT, UNIQUE(payment_id, type, source));
    CREATE TABLE tenant_property_unlocks (tenant_id INTEGER,property_id INTEGER,payment_id INTEGER,transaction_reference TEXT, UNIQUE(tenant_id,property_id));
    CREATE TABLE property_inspection_requests (payment_id INTEGER,tenant_id INTEGER,status TEXT,paid_at TIMESTAMP,updated_at TIMESTAMP);
    CREATE TABLE landlord_listing_assistance_requests (payment_id INTEGER,status TEXT);
    CREATE TABLE tenant_location_access_payments (id INTEGER PRIMARY KEY,payment_id INTEGER,tenant_id INTEGER,
      transaction_reference TEXT,state_id INTEGER,state_name TEXT,lga_name TEXT,location_key TEXT,payment_status TEXT,completed_at TIMESTAMP,expires_at TIMESTAMP);
    CREATE TABLE tenant_location_access_grants(tenant_id INTEGER,state_id INTEGER,state_name TEXT,lga_name TEXT,location_key TEXT,
      payment_id INTEGER,transaction_reference TEXT,granted_at TIMESTAMP,expires_at TIMESTAMP, UNIQUE(tenant_id,state_id,location_key));
    INSERT INTO users (id) VALUES (4);
    INSERT INTO properties (id,landlord_id) VALUES (10,4);
  `);
  await pg.exec(fs.readFileSync(path.join(__dirname, '../migrations/2085_paystack_reconciliation.sql'), 'utf8'));
  const database = { async query(sql, params) {
    const result = await pg.query(sql, params);
    return { ...result, rowCount: result.rows.length || result.affectedRows };
  } };
  database.connect = async () => ({ ...database, release() {} });
  return database;
}

async function addPayment(db, id, type, status = 'pending', method = 'paystack') {
  return (await db.query(
    `INSERT INTO payments (id,user_id,property_id,payment_type,amount,currency,payment_method,transaction_reference,
      payment_status,listing_plan_id,listing_duration_days)
     VALUES ($1,4,10,$2,500,'NGN',$3,$4,$5,'plan_30',30) RETURNING *`, [id, type, method, 'REF_' + id, status]
  )).rows[0];
}

const provider = transactions => ({
  get: async endpoint => ({
    data: { status: true, data: transactions[endpoint.split('/').at(-1)] },
  }),
});

test('strict verification requires a successful reference, amount and currency', () => {
  const payment = { transaction_reference: 'X', amount: 500, currency: 'NGN' };
  assert.equal(transactionMatches(payment, gateway('X')), true);
  for (const fields of [{ reference: 'Y' }, { status: 'pending' }, { amount: 500 }, { currency: 'USD' }]) {
    assert.equal(transactionMatches(payment, gateway('X', fields)), false);
  }
});

test('pending wallet payment and old paid rent receive exactly one credit each', async t => {
  const database = await fixture(t);
  const walletPayment = await addPayment(database, 1, 'wallet_funding');
  const rentPayment = await addPayment(database, 2, 'rent_payment', 'completed');
  const credit = async ({ executor, paymentId }, source) => {
    return (await executor.query(
      "INSERT INTO wallet_transactions VALUES ($1,'credit',$2) RETURNING *", [paymentId, source]
    )).rows[0];
  };
  const dependencies = { wallet: {
    ensureWalletLedgerSchema: async () => {},
    creditWallet: data => credit(data, 'wallet_funding'),
    creditLandlordRentPayment: data => credit(data, 'rent_payment'),
  } };
  const api = provider({ REF_1: gateway('REF_1'), REF_2: gateway('REF_2', { metadata: { landlord_id: 4 } }) });
  const apply = (db, row, result) => applyVerifiedPayment(db, row, result, dependencies);
  assert.equal((await reconcilePayments({ database, api, apply })).applied, 2);
  assert.equal((await reconcilePayments({ database, api, apply })).checked, 0);
  assert.equal(await apply(database, rentPayment, gateway('REF_2', { metadata: { landlord_id: 4 } })), 'already_applied');
  assert.equal((await database.query('SELECT * FROM wallet_transactions')).rowCount, 2);
  const updated = (await database.query('SELECT * FROM payments WHERE id=$1', [walletPayment.id])).rows[0];
  assert.equal(updated.payment_status, 'completed');
  assert.equal(updated.gateway_response.authorization, undefined);
});

test('wallet failure rolls back the paid state and leaves a retry for next time', async t => {
  const database = await fixture(t);
  await addPayment(database, 1, 'wallet_funding');
  const apply = async (db, row, result) => applyVerifiedPayment(db, row, result, { wallet: {
    ensureWalletLedgerSchema: async () => {},
    creditWallet: async () => { throw new Error('balance update failed'); },
  } });
  assert.equal((await reconcilePayments({ database, api: provider({ REF_1: gateway('REF_1') }), apply })).errors, 1);
  assert.equal((await database.query('SELECT payment_status FROM payments')).rows[0].payment_status, 'pending');
  assert.equal((await database.query('SELECT outcome FROM paystack_payment_reconciliation')).rows[0].outcome, 'retry');
});

test('services use their stored target and avoid replay or expired legacy listing grants', async t => {
  const db = await fixture(t);
  const unlock = await addPayment(db, 1, 'property_unlock', 'completed');
  const inspection = await addPayment(db, 2, 'property_inspection_fee');
  await db.query("INSERT INTO property_inspection_requests VALUES (2,4,'pending_payment',NULL,NULL)");
  await assert.rejects(applyVerifiedPayment(db, unlock, gateway('REF_1', { metadata: { property_id: 999 } })), /provider_payment_owner_or_service_mismatch/);
  assert.equal(await applyVerifiedPayment(db, unlock, gateway('REF_1')), 'applied');
  assert.equal(await applyVerifiedPayment(db, inspection, gateway('REF_2')), 'applied');
  assert.equal((await db.query('SELECT property_id FROM tenant_property_unlocks')).rows[0].property_id, 10);
  assert.equal((await db.query('SELECT status FROM property_inspection_requests')).rows[0].status, 'paid');
  const listing = await addPayment(db, 3, 'landlord_listing');
  let calls = 0;
  const hooks = { applyListing: async () => { calls++; return { id: 10 }; } };
  assert.equal(await applyVerifiedPayment(db, listing, gateway('REF_3'), hooks), 'applied');
  assert.equal(await applyVerifiedPayment(db, listing, gateway('REF_3'), hooks), 'already_applied');
  const old = await addPayment(db, 4, 'landlord_listing', 'completed');
  await assert.rejects(applyVerifiedPayment(db, old, gateway('REF_4'), hooks), /legacy_listing_requires_review/);
  assert.equal(calls, 1);
});

test('unpaid, mismatched, unsupported, refunded and manual payments never grant service', async t => {
  const database = await fixture(t);
  await addPayment(database, 1, 'property_unlock');
  await addPayment(database, 2, 'property_unlock');
  await addPayment(database, 3, 'general_platform_fee');
  await addPayment(database, 4, 'property_unlock', 'refunded');
  await addPayment(database, 5, 'property_unlock', 'pending', 'bank_transfer');
  const api = provider({ REF_1: gateway('REF_1', { status: 'pending' }), REF_2: gateway('REF_2', { currency: 'USD' }), REF_3: gateway('REF_3') });
  const summary = await reconcilePayments({ database, api });
  assert.deepEqual(summary, { checked: 3, applied: 0, review: 2, errors: 0 });
  assert.equal((await database.query('SELECT * FROM tenant_property_unlocks')).rowCount, 0);
  assert.deepEqual((await reviewStatus(database)).payments.map(p => p.outcome).sort(), ['review','review']);
});

test('daily settlement pages store totals and exceptions without updating money', async t => {
  const database = await fixture(t);
  await addPayment(database, 1, 'wallet_funding', 'completed');
  await addPayment(database, 2, 'property_unlock', 'pending');
  await addPayment(database, 3, 'wallet_funding', 'completed');
  const seen = [];
  const api = { async get(endpoint, { params }) {
    seen.push([endpoint, params.page]);
    const data = endpoint === '/settlement' ? [{
      id: 42, settlement_date: paidAt, currency: 'NGN', total_processed: 200000,
      total_fees: 3900, effective_amount: 196100, status: 'success',
    }] : params.page === 1 ? [gateway('REF_1'), gateway('REF_2')]
      : [gateway('REF_3', { amount: 40000 }), gateway('UNKNOWN')];
    return { data: { status: true, data, meta: { page: params.page, pageCount: endpoint === '/settlement' ? 1 : 2 } } };
  } };
  for (let run = 0; run < 2; run++) {
    assert.deepEqual(await checkSettlements({ database, api }), { settlements: 1, transactions: 4, exceptions: 3, errors: 0 });
  }
  const report = await reviewStatus(database);
  assert.equal(report.settlements.length, 1);
  assert.equal(Number(report.settlements[0].net_kobo), 196100);
  assert.deepEqual(report.exceptions.map(e => e.reason).sort(), [
    'amount_or_currency_mismatch', 'local_payment_not_complete', 'unknown_reference',
  ]);
  assert.ok(seen.some(([endpoint,page]) => endpoint === '/settlement/42/transactions' && page === 2));
  assert.equal((await database.query("SELECT payment_status FROM payments WHERE id=2")).rows[0].payment_status, 'pending');
  assert.equal((await database.query('SELECT * FROM wallet_transactions')).rowCount, 0);
});

test('an interrupted settlement page cannot overwrite the stored check', async t => {
  const database = await fixture(t);
  const api = { async get(endpoint, { params }) {
    if (endpoint === '/settlement') return { data: { status: true, data: [{
      id: 2, settlement_date: paidAt, currency: 'NGN', total_processed: 50000, total_fees: 0,
      effective_amount: 50000, status: 'success',
    }], meta: { pageCount: 1 } } };
    if (params.page === 2) throw new Error('network interrupted');
    return { data: { status: true, data: [gateway('UNKNOWN')], meta: { pageCount: 2 } } };
  } };
  assert.equal((await checkSettlements({ database, api })).errors, 1);
  assert.equal((await reviewStatus(database)).settlements.length, 0);
});

test('property request reconciliation resumes a paid request without duplicate submission', async t => {
  const database = await fixture(t);
  await database.query("INSERT INTO tenant_property_alert_payments (transaction_reference,payment_status,amount,currency,payment_method) VALUES ('REQUEST','completed',500,'NGN','paystack')");
  const api = provider({ REQUEST: gateway('REQUEST', {customer:{email:'person@example.test'}}) });
  let submissions = 0;
  const complete = async (reference, payment) => {
    assert.equal(payment.customer.email, 'person@example.test');
    assert.equal(payment.authorization, undefined);
    submissions++;
    await database.query('UPDATE tenant_property_alert_payments SET created_alert_id=12 WHERE transaction_reference=$1',[reference]);
    return { id: 12 };
  };
  assert.equal((await reconcilePropertyRequests({ database, api, complete })).applied, 1);
  assert.equal((await reconcilePropertyRequests({ database, api, complete })).checked, 0);
  assert.equal(submissions, 1);
});

test('a rent recovery is flagged if the landlord has changed', async t => {
  const db = await fixture(t);
  const row = await addPayment(db, 1, 'rent_payment');
  await assert.rejects(applyVerifiedPayment(db, row, gateway('REF_1', {metadata:{landlord_id: 44}}), {
    wallet: {ensureWalletLedgerSchema: async () => {}, creditLandlordRentPayment: async () => assert.fail('wrong beneficiary was credited')},
  }), /rent_beneficiary_requires_review/);
  assert.equal((await db.query('SELECT payment_status FROM payments')).rows[0].payment_status, 'pending');
});
