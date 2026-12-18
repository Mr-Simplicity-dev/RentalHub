const axios = require('../config/utils/ssrfGuard');
const db = require('../config/middleware/database');
const wallet = require('./walletLedgerService');
const logger = require('../config/utils/logger');
const { FEATURED_LISTING_PLAN_ID, applyListingPlanToProperty } = require('../config/utils/featuredListing');
const { TENANT_LOCATION_ACCESS_DAYS } = require('../config/utils/tenantLocationAccess');

const API = 'https://api.paystack.co';
const recoverable = new Set([
  'wallet_funding', 'rent_payment', 'property_unlock', 'property_inspection_fee',
  'tenant_subscription', 'landlord_subscription', 'landlord_listing',
  'tenant_location_access', 'agent_access_fee',
]);

function providerClient(secret = process.env.PAYSTACK_SECRET_KEY) {
  if (!secret) throw new Error('Paystack credentials are unavailable');
  return axios.create({
    baseURL: API,
    headers: { Authorization: 'Bearer ' + secret },
    timeout: 8000,
    maxRedirects: 0,
  });
}

function amountInKobo(amount) {
  return Math.round(Number(amount) * 100);
}

function transactionMatches(payment, transaction) {
  return transaction?.status === 'success'
    && transaction.reference === payment.transaction_reference
    && Number.isSafeInteger(transaction.amount)
    && transaction.amount > 0
    && transaction.amount === amountInKobo(payment.amount)
    && transaction.currency === payment.currency;
}

function exception(reason) {
  return Object.assign(new Error(reason), { reviewReason: reason });
}

async function inTransaction(database, action) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function recordOutcome(database, id, outcome, reason) {
  await database.query(
    `INSERT INTO paystack_payment_reconciliation (payment_id, outcome, reason)
     SELECT id, $2, $3 FROM payments WHERE id = $1
     ON CONFLICT (payment_id) DO UPDATE
     SET outcome = EXCLUDED.outcome, reason = EXCLUDED.reason, checked_at = NOW()
     WHERE paystack_payment_reconciliation.outcome <> 'applied'`,
    [id, outcome, reason]
  );
}

async function applyVerifiedPayment(database, candidate, transaction, dependencies = {}) {
  if (!transactionMatches(candidate, transaction)) throw exception('reference_amount_or_currency_mismatch');
  if (!recoverable.has(candidate.payment_type)) throw exception('payment_type_requires_review');

  const ledger = dependencies.wallet || wallet;
  const applyListing = dependencies.applyListing || applyListingPlanToProperty;
  if (['wallet_funding', 'rent_payment'].includes(candidate.payment_type)) {
    await ledger.ensureWalletLedgerSchema(database);
  }

  const outcome = await inTransaction(database, async client => {
    const row = (await client.query(
      "SELECT * FROM payments WHERE id = $1 AND payment_method = 'paystack' FOR UPDATE",
      [candidate.id]
    )).rows[0];
    if (!row || !['pending', 'completed'].includes(row.payment_status)) return 'terminal';
    if (!transactionMatches(row, transaction) || row.payment_type !== candidate.payment_type) {
      throw exception('payment_changed_during_verification');
    }
    const metadata = transaction.metadata;
    if (metadata && typeof metadata === 'object' && (
      (metadata.payment_id != null && Number(metadata.payment_id) !== Number(row.id))
      || (metadata.user_id != null && Number(metadata.user_id) !== Number(row.user_id))
      || (metadata.property_id != null && Number(metadata.property_id) !== Number(row.property_id))
      || (metadata.payment_type && metadata.payment_type !== row.payment_type)
    )) throw exception('provider_payment_owner_or_service_mismatch');
    const prior = (await client.query(
      'SELECT outcome FROM paystack_payment_reconciliation WHERE payment_id = $1', [row.id]
    )).rows[0];
    if (prior?.outcome === 'applied') return 'already_applied';

    const wasPending = row.payment_status === 'pending';
    const confirmedTime = new Date(transaction.paid_at || transaction.paidAt || '');
    if (!Number.isFinite(confirmedTime.getTime()) || confirmedTime.getTime() > Date.now() + 300000) {
      throw exception('invalid_provider_payment_date');
    }
    if (wasPending) {
      // Store only fields needed by the application, with no card or bank authorization payload.
      const record = {
        reference: transaction.reference, amount: transaction.amount, currency: transaction.currency,
        status: transaction.status, paid_at: confirmedTime.toISOString(), channel: transaction.channel,
      };
      await client.query(
        `UPDATE payments SET payment_status = 'completed', completed_at = $2,
                gateway_response = $3, payment_channel = $4 WHERE id = $1`,
        [row.id, confirmedTime.toISOString(), JSON.stringify(record), transaction.channel || null]
      );
    }

    const args = [row.id, row.user_id, row.property_id, row.transaction_reference];
    let result;
    switch (row.payment_type) {
      case 'wallet_funding':
        result = await ledger.creditWallet({
          userId: row.user_id, paymentId: row.id, amount: row.amount, source: 'wallet_funding',
          reference: row.transaction_reference, description: 'Wallet funding ' + row.transaction_reference,
          executor: client,
        });
        if (!result) throw exception('wallet_credit_target_missing');
        break;
      case 'rent_payment': {
        const owner = (await client.query(
          'SELECT landlord_id FROM properties WHERE id = $1 FOR SHARE', [row.property_id]
        )).rows[0];
        if (!owner?.landlord_id || Number(transaction.metadata?.landlord_id) !== Number(owner.landlord_id)) {
          throw exception('rent_beneficiary_requires_review');
        }
        result = await ledger.creditLandlordRentPayment({
          paymentId: row.id, reference: row.transaction_reference, executor: client,
        });
        if (!result) throw exception('rent_credit_target_missing');
        break;
      }
      case 'property_unlock':
        result = await client.query(
          `INSERT INTO tenant_property_unlocks (tenant_id, property_id, payment_id, transaction_reference)
           SELECT $2, id, $1, $4 FROM properties WHERE id = $3 AND deleted_at IS NULL
           ON CONFLICT (tenant_id, property_id) DO NOTHING`, args
        );
        if (!result.rowCount && !(await client.query(
          'SELECT 1 FROM tenant_property_unlocks WHERE tenant_id = $1 AND property_id = $2',
          [row.user_id, row.property_id]
        )).rowCount) throw exception('property_unlock_target_missing');
        break;
      case 'property_inspection_fee':
        result = await client.query(
          `UPDATE property_inspection_requests SET status = CASE WHEN status = 'pending_payment' THEN 'paid' ELSE status END,
             paid_at = COALESCE(paid_at, $3), updated_at = NOW()
           WHERE payment_id = $1 AND tenant_id = $2
             AND (status = 'pending_payment' OR paid_at IS NOT NULL)`, [row.id, row.user_id, confirmedTime]
        );
        if (!result.rowCount) throw exception('inspection_not_eligible');
        break;
      case 'agent_access_fee':
        if (!(await client.query(
          'SELECT 1 FROM landlord_listing_assistance_requests WHERE payment_id = $1', [row.id]
        )).rowCount) throw exception('assistance_request_missing');
        // Its existing service distributes commission before changing the request status.
        return 'activate_assistance';
      case 'landlord_listing':
        if (!wasPending) throw exception('legacy_listing_requires_review');
        if (Date.now() - confirmedTime.getTime() > 7 * 86400000) throw exception('old_listing_requires_review');
        if (!row.listing_plan_id || !Number.isInteger(Number(row.listing_duration_days)) || Number(row.listing_duration_days) <= 0) {
          throw exception('listing_plan_requires_review');
        }
        if (row.listing_plan_id === FEATURED_LISTING_PLAN_ID && !(await client.query(
          'SELECT 1 FROM properties WHERE id = $1 AND landlord_id = $2 AND is_verified AND is_available AND deleted_at IS NULL FOR UPDATE',
          [row.property_id, row.user_id]
        )).rowCount) throw exception('featured_property_not_eligible');
        if (!(await applyListing(client, {
          planId: row.listing_plan_id, days: row.listing_duration_days, propertyId: row.property_id,
          userId: row.user_id, paymentId: row.id,
        }))) throw exception('listing_not_eligible');
        break;
      case 'tenant_location_access': {
        const access = (await client.query(
          `SELECT * FROM tenant_location_access_payments
           WHERE payment_id = $1 AND tenant_id = $2 AND transaction_reference = $3 FOR UPDATE`,
          [row.id, row.user_id, row.transaction_reference]
        )).rows[0];
        if (!access) throw exception('location_access_target_missing');
        const days = Number(TENANT_LOCATION_ACCESS_DAYS || 30);
        const expiry = new Date(confirmedTime.getTime() + days * 86400000);
        await client.query(
          `INSERT INTO tenant_location_access_grants
             (tenant_id,state_id,state_name,lga_name,location_key,payment_id,transaction_reference,granted_at,expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (tenant_id, state_id, location_key) DO UPDATE SET
             state_name = EXCLUDED.state_name, lga_name = EXCLUDED.lga_name, payment_id = EXCLUDED.payment_id,
             transaction_reference = EXCLUDED.transaction_reference, granted_at = EXCLUDED.granted_at,
             expires_at = EXCLUDED.expires_at
           WHERE tenant_location_access_grants.expires_at < EXCLUDED.expires_at`,
          [row.user_id, access.state_id, access.state_name, access.lga_name, access.location_key,
            row.id, row.transaction_reference, confirmedTime, expiry]
        );
        await client.query(
          `UPDATE tenant_location_access_payments SET payment_status = 'completed',
           completed_at = COALESCE(completed_at,$2), expires_at = COALESCE(expires_at,$3) WHERE id = $1`,
          [access.id, confirmedTime, expiry]
        );
        break;
      }
      case 'tenant_subscription':
      case 'landlord_subscription': {
        const days = Number(row.subscription_duration_days || 30);
        if (!Number.isInteger(days) || days < 1 || days > 366) throw exception('subscription_term_requires_review');
        const expiry = new Date(confirmedTime.getTime() + days * 86400000);
        result = await client.query(
          `UPDATE users SET subscription_expires_at = GREATEST(subscription_expires_at, $2),
           subscription_active = CASE WHEN GREATEST(subscription_expires_at, $2) > NOW()
             THEN TRUE ELSE subscription_active END, updated_at = NOW() WHERE id = $1`, [row.user_id, expiry]
        );
        if (!result.rowCount) throw exception('subscription_owner_missing');
        break;
      }
    }
    await recordOutcome(client, row.id, 'applied', 'verified_and_fulfilled');
    return 'applied';
  });

  if (outcome === 'activate_assistance') {
    const activate = dependencies.activateAssistance || (async id => {
      const { createListingAssistanceService } = require('./listingAssistanceService');
      const { createNotification } = require('../config/utils/notificationService');
      await createListingAssistanceService({ db: database, notify: createNotification }).activatePaidRequest(id);
    });
    await activate(candidate.id);
    const stillWaiting = (await database.query(
      "SELECT 1 FROM landlord_listing_assistance_requests WHERE payment_id = $1 AND status = 'awaiting_payment'",
      [candidate.id]
    )).rowCount;
    if (stillWaiting) throw new Error('Assistance activation will retry');
    await recordOutcome(database, candidate.id, 'applied', 'verified_and_fulfilled');
    return 'applied';
  }

  return outcome;
}

async function reconcilePayments({
  database = db, api = providerClient(), apply = applyVerifiedPayment, afterApply = async () => {}, limit = 20,
} = {}) {
  const { rows } = await database.query(
    `SELECT p.id, p.payment_type, p.transaction_reference, p.payment_status, p.amount, p.currency
     FROM payments p
     LEFT JOIN paystack_payment_reconciliation c ON c.payment_id = p.id
     WHERE p.payment_method = 'paystack' AND p.transaction_reference IS NOT NULL
      AND COALESCE(c.outcome,'') NOT IN ('applied','review')
      AND (c.checked_at IS NULL OR c.checked_at < NOW() - INTERVAL '15 minutes')
      AND (
        (p.payment_status = 'pending' AND p.created_at BETWEEN NOW() - INTERVAL '30 days' AND NOW() - INTERVAL '3 minutes')
        OR (p.payment_status = 'completed' AND (
          (p.payment_type IN ('wallet_funding','rent_payment') AND NOT EXISTS (
            SELECT 1 FROM wallet_transactions w WHERE w.payment_id = p.id
              AND w.type = 'credit' AND w.source = p.payment_type
          ))
          OR (p.payment_type = 'property_unlock' AND NOT EXISTS (
            SELECT 1 FROM tenant_property_unlocks u WHERE u.tenant_id = p.user_id AND u.property_id = p.property_id
          ))
          OR (p.payment_type = 'property_inspection_fee' AND EXISTS (
            SELECT 1 FROM property_inspection_requests i WHERE i.payment_id = p.id AND i.status = 'pending_payment'
          ))
          OR (p.payment_type = 'landlord_listing' AND p.completed_at > NOW() - INTERVAL '30 days'
             AND EXISTS (SELECT 1 FROM properties property WHERE property.id = p.property_id AND
               CASE WHEN p.listing_plan_id = 'featured_listing_30'
               THEN COALESCE(property.featured_until <= p.completed_at, TRUE)
               ELSE COALESCE(property.expires_at <= p.completed_at, TRUE) END))
          OR (p.payment_type = 'agent_access_fee' AND EXISTS (
            SELECT 1 FROM landlord_listing_assistance_requests a WHERE a.payment_id = p.id AND a.status = 'awaiting_payment'
          ))
          OR (p.payment_type = 'tenant_location_access' AND EXISTS (
            SELECT 1 FROM tenant_location_access_payments t WHERE t.payment_id = p.id AND t.payment_status = 'pending'
          ))
          OR (p.payment_type IN ('tenant_subscription','landlord_subscription')
             AND p.completed_at > NOW() - INTERVAL '30 days'
             AND EXISTS (SELECT 1 FROM users u WHERE u.id = p.user_id
               AND (u.subscription_expires_at IS NULL OR u.subscription_expires_at <= p.completed_at)))
        ))
      )
     ORDER BY c.checked_at NULLS FIRST, (p.payment_status = 'completed') DESC, p.id LIMIT $1`, [limit]
  );
  const result = { checked: 0, applied: 0, review: 0, errors: 0 };
  for (const payment of rows) {
    result.checked++;
    try {
      const response = await api.get('/transaction/verify/' + encodeURIComponent(payment.transaction_reference));
      if (response.data?.status !== true || !response.data?.data?.status) throw new Error('Invalid Paystack verification response');
      const transaction = response.data.data;
      if (transaction.status !== 'success') {
        const needsReview = payment.payment_status === 'completed' || ['reversed','refunded'].includes(transaction.status);
        await recordOutcome(database, payment.id, needsReview ? 'review' : 'waiting',
          needsReview ? 'provider_reports_non_success' : 'provider_not_paid');
        if (needsReview) result.review++;
        continue;
      }
      if (await apply(database, payment, transaction) === 'applied') {
        result.applied++;
        await afterApply(payment);
      }
    } catch (error) {
      if (error.reviewReason) {
        result.review++;
        await recordOutcome(database, payment.id, 'review', error.reviewReason);
      } else {
        result.errors++;
        await recordOutcome(database, payment.id, 'retry', 'verification_or_fulfilment_retry');
        if ([401, 403, 429].includes(error.response?.status)) break;
      }
    }
  }
  logger.info('Paystack payment reconciliation', result);
  return result;
}

async function reconcilePropertyRequests({
  database = db, api = providerClient(), complete = null, limit = 10,
} = {}) {
  if (!(await database.query("SELECT to_regclass('tenant_property_alert_payments') AS relation")).rows[0]?.relation) {
    return { skipped: true, reason: 'PROPERTY_REQUESTS_NOT_INITIALIZED' };
  }
  const finish = complete || require('../config/utils/propertyAlertService').completeVerifiedTenantAlertPayment;
  const { rows } = await database.query(
    `SELECT p.transaction_reference, p.payment_status, p.amount, p.currency
     FROM tenant_property_alert_payments p LEFT JOIN paystack_property_request_checks c USING (transaction_reference)
     WHERE p.payment_method = 'paystack' AND p.created_alert_id IS NULL
       AND p.payment_status IN ('pending','completed')
       AND (p.payment_status = 'completed' OR p.created_at BETWEEN NOW() - INTERVAL '30 days' AND NOW() - INTERVAL '3 minutes')
       AND COALESCE(c.outcome,'') NOT IN ('applied','review')
       AND (c.checked_at IS NULL OR c.checked_at < NOW() - INTERVAL '15 minutes')
     ORDER BY c.checked_at NULLS FIRST, (p.payment_status = 'completed') DESC, p.id LIMIT $1`, [limit]
  );
  const result = { checked: 0, applied: 0, review: 0, errors: 0 };
  for (const row of rows) {
    result.checked++;
    let outcome, reason, stop;
    try {
      const { data } = await api.get('/transaction/verify/' + encodeURIComponent(row.transaction_reference));
      const payment = data?.data;
      if (data?.status !== true || !payment?.status) throw new Error('Invalid Paystack verification response');
      if (payment.status !== 'success') {
        outcome = row.payment_status === 'completed' || payment.status === 'reversed' ? 'review' : 'waiting';
        reason = 'provider_reports_non_success';
      } else if (!transactionMatches(row, payment)) {
        outcome = 'review';
        reason = 'reference_amount_or_currency_mismatch';
      } else {
        const requested = await finish(row.transaction_reference, {
          status: payment.status, reference: payment.reference, amount: payment.amount,
          currency: payment.currency, customer: { email: payment.customer?.email },
        });
        if (!requested) throw new Error('Property request could not be recorded');
        outcome = 'applied';
        reason = 'verified_and_submitted_for_review';
      }
    } catch (error) {
      outcome = [402,409].includes(error.statusCode) ? 'review' : 'retry';
      reason = outcome === 'review' ? 'request_payment_details_require_review' : 'verification_or_fulfilment_retry';
      stop = [401,403,429].includes(error.response?.status);
    }
    await database.query(
      `INSERT INTO paystack_property_request_checks (transaction_reference,outcome,reason)
       VALUES ($1,$2,$3) ON CONFLICT (transaction_reference) DO UPDATE SET
       outcome=EXCLUDED.outcome, reason=EXCLUDED.reason, checked_at=NOW()
       WHERE paystack_property_request_checks.outcome <> 'applied'`,
      [row.transaction_reference, outcome, reason]
    );
    if (outcome === 'applied') result.applied++;
    if (outcome === 'review') result.review++;
    if (outcome === 'retry') result.errors++;
    if (stop) break;
  }
  logger.info('Paystack property request reconciliation', result);
  return result;
}

module.exports = { reconcilePropertyRequests, amountInKobo, providerClient, inTransaction, transactionMatches, applyVerifiedPayment, reconcilePayments };
