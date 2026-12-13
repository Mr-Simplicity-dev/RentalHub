const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { transportScope, listTickets, listAlerts, escalate } = require('../services/transportWorkspace');

const ikeja = { id: 11, user_type: 'lga_transportation_admin', assigned_state: 'Lagos', assigned_city: 'Ikeja' };
const ojodu = { id: 12, user_type: 'lga_transportation_admin', assigned_state: 'Lagos', assigned_city: 'Ojodu' };
const lagos = { id: 13, user_type: 'state_transportation_admin', assigned_state: 'Lagos' };
const national = { id: 14, user_type: 'super_transportation_admin' };
const zone = { id: 15, user_type: 'zonal_transportation_admin', assigned_zone: 'South West' };

test('transport workspace assignment is required and input cannot select a wider region', () => {
  assert.throws(() => transportScope({ user_type: 'tenant', assigned_state: 'Lagos' }), { statusCode: 403 });
  assert.throws(() => transportScope({ user_type: 'zonal_transportation_admin' }), { statusCode: 403 });
  assert.deepEqual(transportScope(ikeja), { level: 'local', states: ['lagos'], city: 'ikeja' });
  assert.ok(transportScope(zone).states.includes('lagos'));
});

test('bookings alert local teams first, scoped replies stay local, and only escalations reach national', async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT);
      CREATE TABLE states (id INTEGER PRIMARY KEY, state_name TEXT, state_code TEXT);
      CREATE TABLE properties (id INTEGER PRIMARY KEY, city TEXT, state_id INTEGER);
      CREATE TABLE transportation_bookings (
        id INTEGER PRIMARY KEY, tenant_id INTEGER, property_id INTEGER, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ,
        booking_date DATE, booking_time TIME, booking_status TEXT, payment_status TEXT, pickup_confirmed_at TIMESTAMPTZ
      );
      CREATE TABLE support_tickets (
        id INTEGER PRIMARY KEY, user_id INTEGER, subject TEXT, description TEXT, status TEXT, priority TEXT, updated_at TIMESTAMPTZ,
        escalation_status TEXT, whatsapp_phone TEXT, contact_name TEXT, state TEXT, lga TEXT, category TEXT,
        related_type TEXT, related_id INTEGER, escalation_department TEXT, last_escalated_at TIMESTAMPTZ, sla_due_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ
      );
      CREATE TABLE support_ticket_replies (id INTEGER PRIMARY KEY, ticket_id INTEGER, created_at TIMESTAMPTZ, is_admin BOOLEAN);
      INSERT INTO users VALUES (1,'Customer'),(2,'Another customer'),(11,'Local'),(12,'Other local'),(13,'State'),(14,'National'),(15,'Zonal');
      INSERT INTO states VALUES (1,'Lagos','LA'),(2,'Kano','KN');
      INSERT INTO properties VALUES (1,'Ikeja',1),(2,'Ojodu',1),(3,'Nassarawa',2);
      INSERT INTO transportation_bookings VALUES
        (101,1,1,NOW(),NOW(),CURRENT_DATE + 1,'08:00','pending','pending',NULL),
        (102,2,2,NOW(),NOW(),CURRENT_DATE - 1,'08:00','confirmed','completed',NULL),
        (103,2,3,NOW(),NOW(),CURRENT_DATE - 1,'08:00','cancelled','completed',NULL);
      INSERT INTO support_tickets (id,user_id,subject,status,updated_at,escalation_status,state,lga,category,related_type,related_id,escalation_department,created_at) VALUES
        (201,1,'My pickup','open',NOW(),'none','Kano','Nassarawa','transportation','transportation_booking',101,'transportation',NOW()),
        (202,2,'Before booking','open',NOW(),'none','Lagos','Ojodu','transportation',NULL,NULL,'transportation',NOW()),
        (203,2,'Unrelated','open',NOW(),'none','Lagos','Ikeja','general',NULL,NULL,'support',NOW()),
        (204,2,'Wrong link','open',NOW(),'none','Lagos','Ojodu','transportation','transportation_booking',101,'transportation',NOW());
    `);
    await pg.exec(fs.readFileSync(require.resolve('../migrations/2082_transport_workspace.sql'), 'utf8'));
    assert.deepEqual((await listTickets(ikeja,null,pg)).map(t => t.id), [201]);
    assert.equal((await listTickets(ikeja,201,pg))[0].booking_id,101);
    assert.equal((await listTickets(ojodu,204,pg))[0].booking_id,null);
    assert.equal((await listTickets(lagos,null,pg)).length,3);
    assert.equal((await listTickets(zone,null,pg)).length,3);
    assert.equal((await listTickets(national,null,pg)).length,0);
    const initial = await listAlerts(ikeja,null,pg);
    assert.equal(initial.unread,2);
    assert.ok(initial.alerts.some(alert => alert.key === 'booking:101'));
    assert.equal((await listAlerts(lagos,null,pg)).alerts.some(alert => alert.key === 'booking:101'),false);
    assert.ok((await listAlerts(ojodu,null,pg)).alerts.some(alert => alert.key.startsWith('pickup:102')));
    await listAlerts(ikeja,'booking:101',pg);
    assert.equal((await listAlerts(ikeja,null,pg)).unread,1);
    assert.deepEqual(await listAlerts(ojodu,'booking:101',pg),[]);
    assert.equal(await escalate(ojodu,201,'Outside my area',pg),null);
    assert.equal((await escalate(ikeja,201,'Pickup needs national help',pg)).id,201);
    assert.equal(await escalate(ikeja,201,'Duplicate',pg),null);
    assert.deepEqual((await listTickets(national,null,pg)).map(t=>t.id),[201]);
    assert.equal((await listAlerts(national,null,pg)).unread,1);
  } finally { await pg.close(); }
});
