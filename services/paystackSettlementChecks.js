const db = require('../config/middleware/database');
const logger = require('../config/utils/logger');
const { providerClient, inTransaction } = require('./paystackReconciliation');

const PAGE_SIZE = 100;
const MAX_PAGES = 100;
const LOOKBACK_DAYS = 14;

// Payment references are unique within each ledger. Different workflows can
// create both a main payment and a specialized receipt for the same reference.
const ledgers = [
  ['payments', 'transaction_reference', 'ROUND(amount * 100)', 'currency', "payment_status IN ('completed','refunded')", "payment_method = 'paystack'"],
  ['tenant_registration_payments', 'transaction_reference', 'ROUND(amount * 100)', 'currency', "payment_status IN ('completed','paid','registered')", "payment_method = 'paystack'"],
  ['tenant_property_alert_payments', 'transaction_reference', 'ROUND(amount * 100)', 'currency', "payment_status = 'completed'", "payment_method = 'paystack'"],
  ['recruitment_applications', 'payment_reference', 'ROUND(application_fee * 100)', "'NGN'", "payment_status IN ('paid','refunded')"],
  ['evidence_verification_payments', 'transaction_reference', 'ROUND(amount * 100)', 'currency', "payment_status IN ('completed','paid','refunded')"],
  ['admin_conduct_submissions', 'payment_reference', 'amount_kobo', 'currency', 'paid_at IS NOT NULL'],
];

async function fetchPages(api, path, filters = {}) {
  const rows = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data } = await api.get(path, { params: { ...filters, perPage: PAGE_SIZE, page } });
    if (data?.status !== true || !Array.isArray(data.data)) throw new Error('Invalid Paystack settlement response');
    const pages = data.meta?.pageCount;
    if (!Number.isInteger(pages) || pages < 0 || (pages === 0 && data.data.length > 0)
        || (data.meta.page != null && Number(data.meta.page) !== page)
        || (pages >= page && !data.data.length && !(page === 1 && data.meta.total === 0))) {
      throw new Error('Incomplete Paystack settlement pagination');
    }
    rows.push(...data.data);
    if (page >= pages) return rows;
  }
  throw new Error('Paystack settlement exceeded the per-run page limit');
}

async function fetchLedger(database, references) {
  const result = new Map();
  if (!references.length) return result;
  for (const [table, ref, amount, currency, paid, filter] of ledgers) {
    // Some installations have not yet used the property-request workflow,
    // whose payment table is created on first use by that workflow.
    if (!(await database.query('SELECT to_regclass($1) AS relation', [table])).rows[0]?.relation) continue;
    const rows = (await database.query(
      `SELECT ${ref} AS reference, ${amount} AS amount_kobo, ${currency} AS currency,
        (${paid}) AS paid FROM ${table} WHERE ${ref} = ANY($1::text[])${filter ? ' AND ' + filter : ''}`,
      [references]
    )).rows;
    for (const row of rows) {
      const list = result.get(row.reference) || [];
      list.push(row);
      result.set(row.reference, list);
    }
  }
  return result;
}

function compareTransaction(transaction, localRows) {
  if (!localRows?.length) return 'unknown_reference';
  const matching = localRows.filter(row =>
    Number(row.amount_kobo) === transaction.amount && row.currency === transaction.currency
  );
  if (!matching.length) return 'amount_or_currency_mismatch';
  if (!matching.some(row => row.paid)) return 'local_payment_not_complete';
  return null;
}

function checkMoney(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid Paystack settlement amount');
  return value;
}

async function checkSettlement(database, api, settlement) {
  const id = String(settlement.id ?? '');
  const date = new Date(settlement.settlement_date || '');
  if ((typeof settlement.id === 'number' && !Number.isSafeInteger(settlement.id)) || !/^\d{1,24}$/.test(id) || !/^[A-Z]{3}$/.test(settlement.currency || '')
      || !Number.isFinite(date.getTime()) || typeof settlement.status !== 'string') {
    throw new Error('Invalid Paystack settlement header');
  }
  const totals = [
    checkMoney(settlement.total_processed), checkMoney(settlement.total_fees),
    checkMoney(settlement.effective_amount ?? settlement.total_amount),
  ];
  const transactions = await fetchPages(api, '/settlement/' + id + '/transactions');
  const exceptions = [];
  const seen = new Set();
  const ledger = await fetchLedger(database, [...new Set(transactions.map(t => t.reference).filter(Boolean))]);
  for (const transaction of transactions) {
    if (typeof transaction.reference !== 'string' || !transaction.reference.trim()
        || transaction.reference.length > 255 || !/^[A-Z]{3}$/.test(transaction.currency || '')) {
      throw new Error('Invalid Paystack settlement transaction');
    }
    checkMoney(transaction.amount);
    const reason = seen.has(transaction.reference) ? 'duplicate_provider_reference'
      : transaction.status !== 'success' ? 'provider_transaction_not_successful'
      : compareTransaction(transaction, ledger.get(transaction.reference));
    seen.add(transaction.reference);
    if (reason) exceptions.push([id, transaction.reference, reason, transaction.amount, transaction.currency]);
  }

  await inTransaction(database, async client => {
    await client.query(
      `INSERT INTO paystack_settlement_checks
        (settlement_id, settlement_date, currency, provider_status, total_processed_kobo,
         fees_kobo, net_kobo, transaction_count, exception_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (settlement_id) DO UPDATE SET
         settlement_date = EXCLUDED.settlement_date, currency = EXCLUDED.currency,
         provider_status = EXCLUDED.provider_status, total_processed_kobo = EXCLUDED.total_processed_kobo,
         fees_kobo = EXCLUDED.fees_kobo, net_kobo = EXCLUDED.net_kobo,
         transaction_count = EXCLUDED.transaction_count, exception_count = EXCLUDED.exception_count, checked_at = NOW()`,
      [id, date, settlement.currency, settlement.status, ...totals, transactions.length, exceptions.length]
    );
    await client.query('DELETE FROM paystack_settlement_exceptions WHERE settlement_id = $1', [id]);
    if (exceptions.length) {
      await client.query(
        `INSERT INTO paystack_settlement_exceptions
          (settlement_id, transaction_reference, reason, amount_kobo, currency)
         SELECT $1, reference, reason, amount, currency
         FROM unnest($2::text[], $3::text[], $4::bigint[], $5::text[]) AS x(reference, reason, amount, currency)
         ON CONFLICT DO NOTHING`,
        [id, exceptions.map(row => row[1]), exceptions.map(row => row[2]),
          exceptions.map(row => row[3]), exceptions.map(row => row[4])]
      );
    }
  });
  return { transactions: transactions.length, exceptions: exceptions.length };
}

async function checkSettlements({ database = db, api = providerClient(), now = new Date() } = {}) {
  const from = new Date(now.getTime() - LOOKBACK_DAYS * 86400000);
  const settlements = await fetchPages(api, '/settlement', { from: from.toISOString(), to: now.toISOString() });
  const summary = { settlements: 0, transactions: 0, exceptions: 0, errors: 0 };
  for (const settlement of settlements) {
    try {
      const result = await checkSettlement(database, api, settlement);
      summary.settlements++;
      summary.transactions += result.transactions;
      summary.exceptions += result.exceptions;
    } catch (error) {
      summary.errors++;
      logger.warn('Paystack settlement review did not finish', {
        code: error.response?.status || error.code || 'SETTLEMENT_CHECK_FAILED',
      });
      if ([401, 403, 429].includes(error.response?.status)) break;
    }
  }
  logger.info('Daily Paystack settlement check', summary);
  return summary;
}

async function reviewStatus(database = db) {
  const hasPropertyRequests = (await database.query("SELECT to_regclass('tenant_property_alert_payments') AS relation")).rows[0]?.relation;
  const requestDetails = hasPropertyRequests ? 'p.amount, p.currency' : "NULL::numeric, 'NGN'";
  const requestJoin = hasPropertyRequests ? 'LEFT JOIN tenant_property_alert_payments p USING (transaction_reference)' : '';
  const [payments, settlements, exceptions] = await Promise.all([
    database.query(`SELECT p.transaction_reference, p.payment_type, p.amount, p.currency, r.outcome, r.reason, r.checked_at
      FROM paystack_payment_reconciliation r JOIN payments p ON p.id = r.payment_id
      WHERE r.outcome IN ('review','retry')
      UNION ALL
      SELECT a.transaction_reference,'property_request',  ${requestDetails},a.outcome,a.reason,a.checked_at
      FROM paystack_property_request_checks a
      ${requestJoin}
      WHERE a.outcome IN ('review','retry') ORDER BY checked_at DESC LIMIT 100`),
    database.query('SELECT * FROM paystack_settlement_checks ORDER BY settlement_date DESC LIMIT 30'),
    database.query(`SELECT e.* FROM paystack_settlement_exceptions e
       JOIN paystack_settlement_checks s USING (settlement_id)
       ORDER BY s.settlement_date DESC, e.settlement_id, e.transaction_reference LIMIT 100`),
  ]);
  return { payments: payments.rows, settlements: settlements.rows, exceptions: exceptions.rows };
}

module.exports = { checkSettlements, reviewStatus };
