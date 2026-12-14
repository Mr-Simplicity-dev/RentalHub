const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { PGlite } = require('@electric-sql/pglite');

test('Customer Support report counts the tickets each team can see', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE support_tickets (
      status text, state text, lga text, whatsapp_phone text, whatsapp_escalation_stage text,
      escalation_status text DEFAULT 'none', assigned_to int,
      created_at timestamptz DEFAULT now(), resolved_at timestamptz
    );
    CREATE TABLE users (
      user_type text, assigned_state text, assigned_city text, assigned_zone text,
      deleted_at timestamptz, account_suspended_at timestamptz
    );
    INSERT INTO support_tickets(status,state,lga,whatsapp_phone,whatsapp_escalation_stage,assigned_to) VALUES
      ('open','Lagos','Ikeja',NULL,NULL,10),
      ('pending','Lagos','Ikeja','fixture','lga',NULL),
      ('closed','Lagos','Ikeja','fixture','zonal',NULL),
      ('in_progress','Ogun','Abeokuta','fixture','zonal',NULL),
      ('open','Imo','Owerri','fixture','zonal',NULL),
      ('resolved','Lagos','Ikeja',NULL,NULL,NULL);
    INSERT INTO users(user_type,assigned_state,assigned_city,assigned_zone) VALUES
      ('lga_support_admin','Lagos','Ikeja','South West'),
      ('zonal_support_admin',NULL,NULL,'South West'),
      ('zonal_support_admin',NULL,NULL,'South East');
  `);
  const path = require.resolve('../../routes/support');
  const original = Module._load;
  let routes;
  Module._load = function (name, parent, main) {
    if (parent?.filename === path && name === '../config/middleware/database') return db;
    return original.call(this, name, parent, main);
  };
  try { routes = require(path); }
  finally { Module._load = original; }
  const stack = routes.stack.find(entry => entry.route?.path === '/admin/dashboard').route.stack;
  async function getReport(user) {
    const req = { user, logger: { error() {} } };
    let status = 200, body;
    const res = { set() {}, status(value) { status = value; return this; }, json(value) { body = value; } };
    if (user.user_type === 'tenant') {
      stack[1].handle(req, res, () => assert.fail('Tenant passed report authorization'));
    } else {
      let allowed = false;
      stack[1].handle(req, res, () => { allowed = true; });
      assert.ok(allowed);
      await stack[2].handle(req, res);
    }
    assert.ok(body);
    return { status, body };
  }

  const zonal = await getReport({ id: 11, user_type: 'zonal_support_admin', assigned_zone: 'South West' });
  assert.equal(zonal.status, 200);
  assert.equal(zonal.body.dashboard.total_tickets, 2);
  assert.equal(zonal.body.dashboard.closed_tickets, 1);
  assert.equal(zonal.body.dashboard.escalated_tickets, 2);
  assert.equal(zonal.body.dashboard.pool_admins, 2);
  const local = await getReport({ id: 10, user_type: 'lga_support_admin', assigned_state: 'Lagos', assigned_city: 'Ikeja' });
  assert.equal(local.body.dashboard.total_tickets, 3);
  assert.equal(local.body.dashboard.open_tickets, 1);
  assert.equal(local.body.dashboard.in_progress_tickets, 1);
  assert.equal(local.body.dashboard.closed_tickets, 1);
  const national = await getReport({ id: 12, user_type: 'super_support_admin' });
  assert.equal(national.body.dashboard.total_tickets, 6);
  assert.equal((await getReport({ id: 13, user_type: 'tenant' })).status, 403);
});
