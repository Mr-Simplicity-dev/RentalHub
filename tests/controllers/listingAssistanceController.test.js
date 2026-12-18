const test = require('node:test');
const assert = require('node:assert/strict');

const databasePath = require.resolve('../../config/middleware/database');
const assistanceServicePath = require.resolve('../../services/listingAssistanceService');
const notificationServicePath = require.resolve('../../config/utils/notificationService');
const axios = require('../../config/utils/ssrfGuard');
const originalAxiosGet = axios.get;
const originalSecret = process.env.PAYSTACK_SECRET_KEY;
let activated = false;
let updateRowCount = 1;
let latestStatus = 'pending';
let paymentUpdateCount = 0;

const db = {
  query: async (sql) => {
    if (sql.includes('FROM payments p')) {
      return {
        rows: [{
          id: 44,
          user_id: 7,
          payment_type: 'agent_access_fee',
          payment_method: 'paystack',
          payment_status: 'pending',
          amount: '6500',
          currency: 'NGN',
        }],
      };
    }
    if (sql.includes('UPDATE payments')) {
      paymentUpdateCount += 1;
      return { rows: [], rowCount: updateRowCount };
    }
    if (sql.includes('SELECT payment_status FROM payments')) {
      return { rows: [{ payment_status: latestStatus }] };
    }
    throw new Error(`Unexpected database query: ${sql}`);
  },
};

require.cache[databasePath] = {
  id: databasePath,
  filename: databasePath,
  loaded: true,
  exports: db,
};
require.cache[assistanceServicePath] = {
  id: assistanceServicePath,
  filename: assistanceServicePath,
  loaded: true,
  exports: {
    createListingAssistanceService: () => ({
      activatePaidRequest: async () => {
        activated = true;
        return { activated: true };
      },
    }),
  },
};
require.cache[notificationServicePath] = {
  id: notificationServicePath,
  filename: notificationServicePath,
  loaded: true,
  exports: { createNotification: async () => {} },
};

process.env.PAYSTACK_SECRET_KEY = 'test-secret';
const controller = require('../../controllers/listingAssistanceController');

const makeResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const makeRequest = () => ({
  params: { reference: 'AGENT_ACCESS_44' },
  user: { id: 7 },
  logger: { error() {} },
});

const setTransaction = (overrides = {}) => {
  axios.get = async () => ({
    data: {
      data: {
        status: 'success',
        reference: 'AGENT_ACCESS_44',
        amount: 650000,
        currency: 'NGN',
        channel: 'card',
        ...overrides,
      },
    },
  });
};

test.beforeEach(() => {
  activated = false;
  updateRowCount = 1;
  latestStatus = 'pending';
  paymentUpdateCount = 0;
  db.query = async (sql) => {
    if (sql.includes('FROM payments p')) {
      return {
        rows: [{
          id: 44,
          user_id: 7,
          payment_type: 'agent_access_fee',
          payment_method: 'paystack',
          payment_status: 'pending',
          amount: '6500',
          currency: 'NGN',
        }],
      };
    }
    if (sql.includes('UPDATE payments')) {
      paymentUpdateCount += 1;
      return { rows: [], rowCount: updateRowCount };
    }
    if (sql.includes('SELECT payment_status FROM payments')) {
      return { rows: [{ payment_status: latestStatus }] };
    }
    throw new Error(`Unexpected database query: ${sql}`);
  };
});

test.after(() => {
  axios.get = originalAxiosGet;
  if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = originalSecret;
});

test('Paystack verification only reports success after persisted completion and activation', async () => {
  setTransaction();
  const res = makeResponse();

  await controller.verifyRequestPayment(makeRequest(), res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(paymentUpdateCount, 1);
  assert.equal(activated, true);
});

test('Paystack verification rejects a mismatched reference without completing payment', async () => {
  setTransaction({ reference: 'SOMEONE_ELSES_PAYMENT' });
  const res = makeResponse();

  await controller.verifyRequestPayment(makeRequest(), res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
  assert.equal(paymentUpdateCount, 0);
  assert.equal(activated, false);
});

test('Paystack verification does not report success when the completion update did not persist', async () => {
  setTransaction();
  updateRowCount = 0;
  latestStatus = 'pending';
  const res = makeResponse();

  await controller.verifyRequestPayment(makeRequest(), res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
  assert.equal(activated, false);
});
