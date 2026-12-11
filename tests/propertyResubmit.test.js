const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const servicePath = require.resolve('../services/propertyUpdateService');
const originalLoad = Module._load;
const state = {
  row: null,
  queries: [],
  notifications: [],
  audits: [],
};

const client = {
  query: async (sql, params = []) => {
    const statement = { sql: sql.replace(/\s+/g, ' ').trim(), params };
    state.queries.push(statement);
    if (statement.sql.startsWith('SELECT * FROM properties')) return { rows: [state.row] };
    if (statement.sql.startsWith('UPDATE properties')) {
      return { rows: [{ ...state.row, status: 'pending', is_verified: false, rejection_reason: null, is_available: true }] };
    }
    return { rows: [] };
  },
  release() {},
};

const db = { connect: async () => client, query: async () => ({ rows: [] }) };
const notificationService = { sendNotification: async (...args) => { state.notifications.push(args); return true; } };

Module._load = function (request, parent, isMain) {
  if (request === '../config/middleware/database') return db;
  if (request === '../config/utils/agentSystem') {
    return { getPropertyManagerContext: async () => ({ authorized: true, landlordUserId: 3 }) };
  }
  if (request === '../config/utils/propertyFeatureSchema') {
    return { validateStructuredFeatures: (value) => ({ valid: true, features: value }) };
  }
  if (request === './activityLogger') {
    return { log: async (...args) => { state.audits.push(args); return true; } };
  }
  if (request === './notificationService') return notificationService;
  return originalLoad.apply(this, arguments);
};

delete require.cache[servicePath];
const service = require(servicePath);

after(() => {
  Module._load = originalLoad;
  delete require.cache[servicePath];
});

const rejectedProperty = (overrides = {}) => ({
  id: 7,
  landlord_id: 3,
  status: 'rejected',
  is_verified: false,
  title: 'Old title',
  description: 'Old description',
  state_id: 4,
  lga_name: 'Ikeja',
  city: 'Lagos',
  area: 'Allen',
  full_address: '1 Example Road',
  latitude: 6.6,
  longitude: 3.3,
  property_type: 'apartment',
  bedrooms: 2,
  bathrooms: 2,
  parking_spaces: 1,
  rent_amount: 1000000,
  payment_frequency: 'yearly',
  caution_deposit: 0,
  amenities: [],
  structured_features: {},
  rejection_reason: 'Add a clearer address.',
  ...overrides,
});

test('a rejected property can be fixed and returned to the pending review queue', async () => {
  state.row = rejectedProperty();
  state.queries = [];
  state.notifications = [];
  state.audits = [];

  const result = await service.resubmit(
    { id: 3, user_type: 'landlord' },
    7,
    { title: 'Corrected title', full_address: '2 Example Road', reason: 'I fixed the title and address.' }
  );

  assert.equal(result.status, 'pending');
  const update = state.queries.find((entry) => entry.sql.startsWith('UPDATE properties'));
  assert.ok(update);
  assert.match(update.sql, /status = 'pending'/);
  assert.match(update.sql, /is_verified = FALSE/);
  assert.match(update.sql, /rejection_reason = NULL/);
  assert.match(update.sql, /is_available = TRUE/);
  assert.ok(update.params.includes('Corrected title'));
  assert.ok(update.params.includes('2 Example Road'));
  assert.equal(update.params.at(-1), 7);
  assert.ok(state.queries.some((entry) => entry.sql.includes("UPDATE property_update_requests SET status='cancelled'")));
  assert.equal(state.audits[0][0].action, 'PROPERTY_RESUBMITTED');
  assert.equal(state.notifications[0][3], 'property_resubmitted');
  assert.match(state.notifications[0][2], /ID 7/);
});

test('a normal update of a rejected property is sent back to review instead of leaving it rejected', async () => {
  state.row = rejectedProperty();
  state.queries = [];
  state.notifications = [];
  state.audits = [];

  const result = await service.submit(
    { id: 3, user_type: 'landlord' },
    7,
    { title: 'Corrected title', reason: 'I fixed the title.' }
  );

  assert.equal(result.status, 'pending');
  assert.ok(!state.queries.some((entry) => entry.sql.startsWith('INSERT INTO property_update_requests')));
  assert.ok(state.queries.some((entry) => entry.sql.includes("status = 'pending'")));
});

test('only a rejected property can use the correction flow', async () => {
  state.row = rejectedProperty({ status: 'available', is_verified: true });

  await assert.rejects(
    service.resubmit(
      { id: 3, user_type: 'landlord' },
      7,
      { title: 'Corrected title', reason: 'I fixed the title.' }
    ),
    /Only a rejected property can be fixed and resubmitted/
  );
});
