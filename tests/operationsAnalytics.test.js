const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const analytics = require('../services/operationsAnalytics');
const { fumigation } = require('../services/transportWorkspace');

test('fumigation stays scoped and analytics distinguishes records, staff and suspension periods', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE users (id INT PRIMARY KEY, full_name TEXT, user_type TEXT, is_active BOOL DEFAULT TRUE, deleted_at TIMESTAMP, account_suspended_at TIMESTAMP);
      CREATE TABLE states (id INT PRIMARY KEY,state_name TEXT,state_code TEXT);
      CREATE TABLE properties (id INT PRIMARY KEY,city TEXT,state_id INT);
      CREATE TABLE tenancy_agreements (id INT PRIMARY KEY,tenant_id INT,landlord_id INT);
      CREATE TABLE transportation_bookings (id INT PRIMARY KEY,created_at TIMESTAMP,booking_status TEXT,completed_at TIMESTAMP);
      CREATE TABLE transportation_driver_profiles (user_id INT,is_available BOOL);
      CREATE TABLE fumigation_team_profiles (id INT PRIMARY KEY,user_id INT);
      CREATE TABLE fumigation_cleaning_categories (id INT PRIMARY KEY,category_type TEXT);
      CREATE TABLE fumigation_cleaning_services (id INT PRIMARY KEY,category_id INT);
      CREATE TABLE fumigation_cleaning_bookings (id INT PRIMARY KEY,tenant_id INT,property_id INT,service_id INT,
        created_at TIMESTAMP,updated_at TIMESTAMP,booking_status TEXT,completed_at TIMESTAMP,booking_date DATE,specific_time TIME,
        preferred_time_slot TEXT,payment_status TEXT,treatment_started_at TIMESTAMPTZ);
      CREATE TABLE support_ticket_replies (ticket_id INT,created_at TIMESTAMP,is_admin BOOL);
      CREATE TABLE support_tickets (id INT PRIMARY KEY,user_id INT,subject TEXT,description TEXT,status TEXT,priority TEXT,
        updated_at TIMESTAMP,escalation_status TEXT,transport_national_escalated_at TIMESTAMPTZ,transport_national_note TEXT,
        last_escalated_at TIMESTAMP,sla_due_at TIMESTAMP,whatsapp_phone TEXT,contact_name TEXT,state TEXT,lga TEXT,category TEXT,
        related_type TEXT,related_id INT,escalation_department TEXT,created_at TIMESTAMP);
      CREATE TABLE transport_workspace_reads(user_id INT,event_key TEXT,PRIMARY KEY(user_id,event_key));
      INSERT INTO users(id,full_name,user_type) VALUES (1,'Tenant','tenant'),(2,'Landlord','landlord'),(3,'Driver','driver'),(4,'Leader','fumigation_team'),(5,'Worker','fumigation_team'),(6,'Local','lga_fumigation_admin'),(7,'National','super_fumigation_admin');
      INSERT INTO states VALUES (1,'Lagos','LA');
      INSERT INTO properties VALUES (1,'Ikeja',1);
      INSERT INTO transportation_bookings VALUES (1,NOW(),'completed',NOW()),(2,NOW()-INTERVAL '100 days','completed',NULL);
      INSERT INTO transportation_driver_profiles VALUES (3,TRUE);
      INSERT INTO fumigation_team_profiles VALUES (9,4);
      INSERT INTO fumigation_cleaning_categories VALUES (1,'fumigation'),(2,'cleaning');
      INSERT INTO fumigation_cleaning_services VALUES (1,1),(2,2);
      INSERT INTO fumigation_cleaning_bookings VALUES (1,1,1,1,NOW(),NOW(),'completed',NOW(),CURRENT_DATE,'08:00','morning','completed',NOW()),
        (2,1,1,2,NOW(),NOW(),'pending',NULL,CURRENT_DATE,'08:00','morning','pending',NULL);
      INSERT INTO support_tickets(id,user_id,subject,status,updated_at,escalation_status,state,lga,category,related_type,related_id,escalation_department,created_at)
      VALUES (1,1,'Fumigation question','open',NOW(),'none','Lagos','Ikeja','fumigation_cleaning','fumigation_cleaning_booking',1,'fumigation',NOW());
      INSERT INTO tenancy_agreements VALUES (1,1,2),(2,1,2);
    `);
    await db.exec(fs.readFileSync(require.resolve('../migrations/2083_fumigation_and_operations_analytics.sql'),'utf8'));
    await db.exec(`
      UPDATE tenancy_agreements SET move_in_confirmed_at=NOW() WHERE id=1;
      INSERT INTO fumigator_roster VALUES (5,9,NULL,NOW());
      UPDATE users SET is_active=FALSE, account_suspended_at=NOW(), suspension_category='policy_violation' WHERE id=1;
      UPDATE users SET is_active=FALSE, account_suspended_at=NOW() WHERE id=2;
      UPDATE users SET is_active=TRUE, account_suspended_at=NULL, suspension_category=NULL WHERE id=1;
    `);
    const all=await analytics.getOperationsAnalytics('all',db);
    assert.equal(all.services.transport.completed,2);
    assert.equal(all.services.transport.completed_date_unknown,1);
    assert.equal(all.services.fumigation.completed,1);
    assert.equal(all.services.cleaning.completed,0);
    assert.equal(all.services.cleaning.today,1);
    assert.equal(all.workforce.available_drivers,1);
    assert.equal(all.workforce.fumigators,1);
    assert.deepEqual(all.move_ins,{confirmed:1,landlords:1,tenants:1});
    assert.equal(all.suspensions.tenant.current_violations,0);
    assert.equal(all.suspensions.tenant.period_violations,1);
    assert.equal(all.suspensions.landlord.unclassified,1);
    assert.equal((await analytics.getOperationsAnalytics('today',db)).services.transport.completed,1);
    const local={id:6,user_type:'lga_fumigation_admin',assigned_state:'Lagos',assigned_city:'Ikeja'};
    const national={id:7,user_type:'super_fumigation_admin'};
    assert.equal((await fumigation.listTickets(national,null,db)).length,0);
    assert.equal((await fumigation.listTickets(local,null,db))[0].booking_id,1);
    assert.equal((await fumigation.listAlerts(local,null,db)).unread,3);
    await fumigation.listAlerts(local,'fumigation:booking:1',db);
    assert.equal((await fumigation.listAlerts(local,null,db)).unread,2);
    await fumigation.escalate(local,1,'Escalate',db);
    assert.equal((await fumigation.listAlerts(national,null,db)).unread,1);
    assert.throws(()=>fumigation.transportScope({user_type:'super_transportation_admin'}),{statusCode:403});
  } finally { await db.close(); }
});

test('overdue queues use the current stage, show total wait, and omit completed and deleted records', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE users (id INT, full_name TEXT, is_active BOOL DEFAULT TRUE, deleted_at TIMESTAMPTZ);
      INSERT INTO users VALUES (1,'Tenant',TRUE,NULL),(2,'Agent',TRUE,NULL),(3,'Deleted',FALSE,NOW()),
        (4,'Paid applicant',TRUE,NULL),(5,'Lawyer',TRUE,NULL),(6,'Assigned client',TRUE,NULL);
      CREATE TABLE tenancy_adjustment_requests (id INT, tenant_id INT, request_type TEXT, status TEXT, requested_at TIMESTAMPTZ, enabled_at TIMESTAMPTZ);
      INSERT INTO tenancy_adjustment_requests VALUES
        (1,1,'grace_period','enabled',NOW()-INTERVAL '4 days',NOW()-INTERVAL '49 hours'),
        (2,1,'grace_period','enabled',NOW()-INTERVAL '4 days',NOW()-INTERVAL '1 hour'),
        (3,1,'grace_period','approved',NOW()-INTERVAL '4 days',NULL),
        (4,3,'grace_period','pending_admin_review',NOW()-INTERVAL '4 days',NULL);
      CREATE TABLE role_state_migration_requests (id INT, user_id INT, requested_at TIMESTAMPTZ, status TEXT,
        outgoing_status TEXT, incoming_status TEXT, from_state TEXT, to_state TEXT);
      INSERT INTO role_state_migration_requests VALUES
        (1,2,NOW()-INTERVAL '4 days','pending','approved','pending','Lagos','FCT'),
        (2,2,NOW()-INTERVAL '2 days','pending','pending','pending','Lagos','FCT');
      CREATE TABLE legal_support_requests (id INT, client_user_id INT, created_at TIMESTAMPTZ, status TEXT, assigned_lawyer_id INT);
      INSERT INTO legal_support_requests VALUES
        (1,1,NOW()-INTERVAL '2 days','pending',NULL),(2,1,NOW()-INTERVAL '2 days','pending',5);
      CREATE TABLE platform_lawyer_transfer_requests (id INT, client_user_id INT, created_at TIMESTAMPTZ, status TEXT,
        from_lawyer_id INT, client_state TEXT);
      INSERT INTO platform_lawyer_transfer_requests VALUES (1,2,NOW()-INTERVAL '3 days','pending',5,'Lagos');
      CREATE TABLE payments (user_id INT, completed_at TIMESTAMPTZ, created_at TIMESTAMPTZ, payment_type TEXT, payment_status TEXT);
      INSERT INTO payments VALUES (4,NOW()-INTERVAL '4 days',NOW(),'lawyer_access_fee','completed'),
        (4,NOW()-INTERVAL '3 days',NOW(),'lawyer_access_fee','completed'),
        (6,NOW()-INTERVAL '3 days',NOW(),'lawyer_access_fee','completed');
      CREATE TABLE legal_authorizations (client_user_id INT, lawyer_user_id INT, property_id INT, status TEXT, granted_by INT);
      INSERT INTO legal_authorizations VALUES (6,5,NULL,'active',5);
    `);
    const grace = await analytics.getOverdueServiceRequests('grace', 1, db);
    assert.equal(grace.total, 1);
    assert.equal(grace.requests[0].stage, 'Awaiting landlord');
    assert.ok(grace.requests[0].waited_minutes >= 4 * 1440);
    const migration = await analytics.getOverdueServiceRequests('migration', 1, db);
    assert.equal(migration.total, 1);
    assert.equal(migration.requests[0].stage, 'Awaiting destination state');
    const lawyer = await analytics.getOverdueServiceRequests('lawyer', 1, db);
    assert.deepEqual(lawyer.requests.map(row => row.id), ['coverage-4','transfer-1','request-1']);
    assert.deepEqual((await analytics.getOverdueServiceRequests('lawyer', 2, db)).requests, []);
    await assert.rejects(analytics.getOverdueServiceRequests('constructor', 1, db), { statusCode: 400 });
  } finally { await db.close(); }
});
