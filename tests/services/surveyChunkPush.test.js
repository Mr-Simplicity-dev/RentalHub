'use strict';
/**
 * Compulsory chunked survey: super-admin push-next-5.
 * DB and web-push are stubbed through the require cache before the
 * services load, so these run without a database or VAPID keys.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const stub = (request, exports) => {
  const resolved = require.resolve(request, { paths: [root, __dirname] });
  require.cache[resolved] = {
    id: resolved, filename: resolved, loaded: true, exports,
  };
};

// ── Mutable DB stub ────────────────────────────────────────────────────────
let queries = [];
let userRow = {};
let responseRow = null;
let pushRowCount = 0;

const dbStub = {
  query: async (sql, params) => {
    queries.push({ sql: String(sql), params });
    const text = String(sql);
    if (/UPDATE users u\s+SET survey_chunk_push_count/.test(text)) {
      return { rows: [], rowCount: pushRowCount };
    }
    if (/FROM push_subscriptions/.test(text)) return { rows: [], rowCount: 0 };
    if (/FROM users WHERE id/.test(text)) return { rows: [userRow], rowCount: 1 };
    if (/FROM survey_responses WHERE user_id/.test(text)) {
      return { rows: responseRow ? [responseRow] : [], rowCount: responseRow ? 1 : 0 };
    }
    if (/FROM survey_responses WHERE id/.test(text)) {
      return { rows: [{ id: 9, survey_type: 'tenant' }], rowCount: 1 };
    }
    if (/INSERT INTO survey_responses/.test(text)) {
      return { rows: [{ id: 10, survey_type: 'tenant' }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  },
};

stub(path.join(root, 'config/middleware/database'), dbStub);
stub(path.join(root, 'config/utils/logger'), { warn() {}, error() {}, info() {} });
stub(path.join(root, 'config/utils/ssrfGuard'), {});
stub(path.join(root, 'services/surveyBoundary'), {});
stub(path.join(root, 'config/utils/surveyContact'), { surveyContact: () => ({}) });
stub('web-push', {
  setVapidDetails() {},
  generateVAPIDKeys: () => ({ publicKey: 'test', privateKey: 'test' }),
  sendNotification: async () => ({}),
});

// 20 tenant questions; missing = keys not present in answers.
const KEYS = Array.from({ length: 20 }, (_, i) => `Q${i + 1}`);
stub(path.join(root, 'config/survey'), {
  SURVEY_VERSION: 3,
  getQuestions: () => KEYS.map((key) => ({ key })),
  getMissingQuestions: (type, answers = {}) =>
    KEYS.filter((key) => answers[key] === undefined),
});

const pushService = require(path.join(root, 'services/pushService'));
const surveyService = require(path.join(root, 'services/surveyService'));

const mockRes = () => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
};
const mockReq = (userType, query = {}) => ({
  user: { id: 1, user_type: userType },
  query,
  body: {},
  logger: { error() {} },
});
const chunkUpdates = () =>
  queries.filter((q) => /SET survey_chunk_push_count = COALESCE/.test(q.sql));

test.beforeEach(() => {
  queries = [];
  userRow = {};
  responseRow = null;
  pushRowCount = 0;
});

test('non-super-admin panel roles cannot push the next 5', async () => {
  for (const role of ['financial_admin', 'state_financial_admin', 'super_support_admin']) {
    queries = [];
    const res = mockRes();
    await pushService.sendSurveyReminders(mockReq(role), res);
    assert.equal(res.statusCode, 403, role);
    assert.equal(chunkUpdates().length, 0, role);
  }
});

test('unknown target never falls through to a chunk push', async () => {
  const res = mockRes();
  await pushService.sendSurveyReminders(mockReq('super_admin', { target: 'everyone' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(chunkUpdates().length, 0);
});

test('test push does not gate anyone', async () => {
  const res = mockRes();
  await pushService.sendSurveyReminders(mockReq('financial_admin', { target: 'test' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.gated_users, 0);
  assert.equal(chunkUpdates().length, 0);
});

test('super-admin push increments only incomplete, non-exempt users and reports the count', async () => {
  pushRowCount = 42;
  const res = mockRes();
  await pushService.sendSurveyReminders(mockReq('super_admin'), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.gated_users, 42);
  assert.match(res.body.message, /pushed to 42 users/);

  const [update] = chunkUpdates();
  assert.ok(update, 'chunk UPDATE ran');
  assert.match(update.sql, /survey_completed_at IS NULL/);
  assert.match(update.sql, /survey_exempt/);
  assert.match(update.sql, /deleted_at IS NULL/);
  // Completion recorded only on the response (linked field capture) counts.
  assert.match(update.sql, /NOT EXISTS[\s\S]*survey_responses[\s\S]*completed_at IS NOT NULL/);
  assert.deepEqual(update.params, [3]);
  // Schema for every column the UPDATE reads is ensured first.
  const alter = queries.find((q) => /ALTER TABLE users/.test(q.sql));
  assert.match(alter.sql, /survey_completed_at/);
  assert.match(alter.sql, /survey_exempt/);
});

const statusFor = async (row, response) => {
  userRow = { user_type: 'tenant', ...row };
  responseRow = response;
  const res = mockRes();
  await surveyService.getMySurveyStatus(mockReq('tenant'), res);
  assert.equal(res.statusCode, 200);
  return res.body.data;
};
const answered = (n) =>
  Object.fromEntries(KEYS.slice(0, n).map((key) => [key, 'yes']));

test('status: no push, no chunk gate', async () => {
  const data = await statusFor({ survey_chunk_push_count: 0 }, { id: 9, answers: {} });
  assert.equal(data.chunk.gate, false);
  assert.deepEqual(data.chunk.next_keys, []);
});

test('status: one push gates on exactly the next 5 unanswered, in order', async () => {
  const data = await statusFor(
    { survey_chunk_push_count: 1 },
    { id: 9, answers: answered(2) },
  );
  // Answered 2 of the required 5: next presented chunk is the following 3.
  assert.equal(data.chunk.gate, true);
  assert.deepEqual(data.chunk.next_keys, ['Q3', 'Q4', 'Q5']);
  assert.equal(data.chunk.remaining_in_chunk, 3);
  assert.equal(data.chunk.remaining_to_ungate, 3);
});

test('status: cumulative pushes present 5 at a time but report the true shortfall', async () => {
  const data = await statusFor(
    { survey_chunk_push_count: 2 },
    { id: 9, answers: answered(3) },
  );
  assert.equal(data.chunk.gate, true);
  assert.deepEqual(data.chunk.next_keys, ['Q4', 'Q5', 'Q6', 'Q7', 'Q8']);
  assert.equal(data.chunk.remaining_in_chunk, 5);
  assert.equal(data.chunk.remaining_to_ungate, 7);
});

test('status: exempt and completed users are never gated', async () => {
  const exempt = await statusFor(
    { survey_chunk_push_count: 9, survey_exempt: true },
    { id: 9, answers: {} },
  );
  assert.equal(exempt.chunk.gate, false);
  assert.equal(exempt.required, false);

  const completed = await statusFor(
    { survey_chunk_push_count: 9, survey_completed_at: new Date() },
    { id: 9, answers: {} },
  );
  assert.equal(completed.chunk.gate, false);

  const completedOnResponse = await statusFor(
    { survey_chunk_push_count: 9 },
    { id: 9, answers: {}, completed_at: new Date() },
  );
  assert.equal(completedOnResponse.chunk.gate, false);
});

test('restart resets the chunk push count with the rest of the survey state', async () => {
  userRow = { user_type: 'tenant' };
  const req = mockReq('tenant');
  req.body = { response_id: 9 };
  const res = mockRes();
  await surveyService.restartSurvey(req, res);
  assert.equal(res.statusCode, 200);
  const reset = queries.find((q) => /survey_chunk_push_count = 0/.test(q.sql));
  assert.ok(reset, 'restart clears survey_chunk_push_count');
  assert.match(reset.sql, /survey_chunk_pushed_at = NULL/);
  assert.match(reset.sql, /survey_completed_at = NULL/);
});
