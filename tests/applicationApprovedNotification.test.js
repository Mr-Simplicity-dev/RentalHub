const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  notifyApplicationApproved,
} = require('../config/utils/applicationApprovedNotificationService');

const approvedApplication = (overrides = {}) => ({
  id: 12,
  tenant_id: 33,
  status: 'approved',
  property_id: 44,
  property_title: 'Flat 2, Ikeja',
  tenant_email: 'tenant@example.com',
  tenant_name: 'Ada',
  ...overrides,
});

const harness = ({ application = approvedApplication(), createNotification } = {}) => {
  const queries = [];
  const notifications = [];
  const emails = [];
  const spoken = [];
  const dbQuery = async (sql, params = []) => {
    queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    if (sql.includes('FROM applications a')) return { rows: application ? [application] : [] };
    return { rows: [] };
  };
  const create = createNotification || (async (...args) => {
    notifications.push(args);
    return { id: notifications.length };
  });
  const sendApplicationStatusUpdate = async (...args) => {
    emails.push(args);
  };
  const emitSpokenEvent = async (event) => {
    spoken.push(event);
    return { id: spoken.length };
  };
  return {
    deps: { dbQuery, createNotification: create, sendApplicationStatusUpdate, emitSpokenEvent },
    queries,
    notifications,
    emails,
    spoken,
  };
};

test('an approved tenant application creates the bell, email and spoken alert once', async () => {
  const h = harness();
  const result = await notifyApplicationApproved(12, h.deps);

  assert.deepEqual(result, { notified: true, duplicate: false });
  assert.equal(h.notifications.length, 1);
  const [userId, type, title, message, link, dedupKey] = h.notifications[0];
  assert.equal(userId, 33);
  assert.equal(type, 'application_approved');
  assert.equal(title, 'Application approved');
  assert.match(message, /Flat 2, Ikeja/);
  assert.match(message, /has been approved/);
  assert.equal(link, '/applications');
  assert.equal(dedupKey, 'application-approved:12:tenant:33');

  assert.deepEqual(h.emails, [[
    'tenant@example.com',
    'Ada',
    'Flat 2, Ikeja',
    'approved',
  ]]);

  assert.equal(h.spoken.length, 1);
  const spoken = h.spoken[0];
  assert.equal(spoken.userId, 33);
  assert.equal(spoken.eventType, 'application_approved');
  assert.equal(spoken.sourceType, 'application');
  assert.equal(spoken.sourceId, 12);
  assert.equal(spoken.dedupKey, 'application-approved-spoken:12:tenant:33');
  assert.equal(spoken.payload.link, '/applications');
});

test('a duplicate approval does not send another email or spoken alert', async () => {
  let createCalls = 0;
  const h = harness({
    createNotification: async () => {
      createCalls += 1;
      return null;
    },
  });
  const result = await notifyApplicationApproved(12, h.deps);

  assert.equal(createCalls, 1);
  assert.deepEqual(result, { notified: false, duplicate: true });
  assert.equal(h.emails.length, 0);
  assert.equal(h.spoken.length, 0);
});

test('only an approved application is loaded for notification', async () => {
  const h = harness({ application: null });
  const result = await notifyApplicationApproved(12, h.deps);

  assert.deepEqual(result, { notified: false, duplicate: false });
  const query = h.queries.find((entry) => entry.sql.includes('FROM applications a'));
  assert.match(query.sql, /a\.status = 'approved'/);
  assert.deepEqual(query.params, [12]);
  assert.equal(h.notifications.length, 0);
  assert.equal(h.emails.length, 0);
  assert.equal(h.spoken.length, 0);
});

test('email or speech failure never removes the saved bell notification', async () => {
  const h = harness();
  h.deps.sendApplicationStatusUpdate = async () => { throw new Error('mail down'); };
  h.deps.emitSpokenEvent = async () => { throw new Error('speech down'); };

  const result = await notifyApplicationApproved(12, h.deps);

  assert.deepEqual(result, { notified: true, duplicate: false });
  assert.equal(h.notifications.length, 1);
});

test('landlord and admin approval paths both call the shared notification helper', () => {
  const applicationService = fs.readFileSync(
    path.join(__dirname, '..', 'services', 'applicationService.js'),
    'utf8'
  );
  const landlordApprove = applicationService.slice(
    applicationService.indexOf('exports.approveApplication'),
    applicationService.indexOf('exports.rejectApplication')
  );
  assert.match(landlordApprove, /notifyApplicationApproved\(applicationId\)/);
  assert.doesNotMatch(landlordApprove, /sendApplicationStatusUpdate/);

  const adminService = fs.readFileSync(
    path.join(__dirname, '..', 'services', 'adminService.js'),
    'utf8'
  );
  const adminApprove = adminService.slice(
    adminService.indexOf('exports.approveApplication'),
    adminService.indexOf('exports.rejectApplication')
  );
  assert.match(adminApprove, /notifyApplicationApproved\(Number\(id\)\)/);

  const emailService = fs.readFileSync(
    path.join(__dirname, '..', 'config', 'utils', 'emailService.js'),
    'utf8'
  );
  const statusUpdate = emailService.slice(
    emailService.indexOf('exports.sendApplicationStatusUpdate'),
    emailService.indexOf('// Send message notification')
  );
  assert.match(statusUpdate, /href="\$\{FRONTEND_URL\}\/applications"/);
  assert.doesNotMatch(statusUpdate, /\/tenant\/applications/);
});
