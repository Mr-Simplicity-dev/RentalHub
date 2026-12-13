const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const transfers = require('../services/lawyerTransfers');
const { getClientServiceAnalytics } = require('../services/operationsAnalytics');

test('review changes only standing platform assignments and preserves scoped access, cases and history', async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE TABLE states(id INT PRIMARY KEY,state_name TEXT);
   CREATE TABLE users(id INT PRIMARY KEY,full_name TEXT,user_type TEXT,assigned_state TEXT,assigned_city TEXT,
    assigned_lga TEXT,assigned_zone TEXT,preferred_state_id INT,preferred_lga_name TEXT,is_active BOOLEAN DEFAULT TRUE,deleted_at TIMESTAMP,account_suspended_at TIMESTAMP);
   CREATE TABLE legal_authorizations(id SERIAL PRIMARY KEY,property_id INT,client_user_id INT,lawyer_user_id INT,granted_by INT,status TEXT,created_at TIMESTAMP DEFAULT NOW(),revoked_at TIMESTAMP);
   CREATE TABLE platform_lawyers(lawyer_user_id INT,is_active BOOL,source_type TEXT);
   CREATE TABLE payments(user_id INT,payment_type TEXT,payment_status TEXT,completed_at TIMESTAMPTZ,created_at TIMESTAMPTZ);
   CREATE TABLE notifications(user_id INT,type TEXT,title TEXT,message TEXT,link TEXT,dedup_key TEXT UNIQUE);
   CREATE TABLE legal_support_requests(client_user_id INT,assigned_lawyer_id INT,created_at TIMESTAMPTZ);
   CREATE TABLE tenancy_adjustment_requests(request_type TEXT,tenant_id INT,status TEXT,requested_at TIMESTAMPTZ,grace_ends_at TIMESTAMPTZ,landlord_reviewed_at TIMESTAMPTZ);
   CREATE TABLE role_state_migration_requests(user_id INT,status TEXT,requested_at TIMESTAMPTZ,reviewed_at TIMESTAMPTZ,migration_applied_at TIMESTAMPTZ);
   INSERT INTO states VALUES(1,'Lagos'),(2,'Kano');
   INSERT INTO users(id,full_name,user_type,assigned_state,preferred_state_id,preferred_lga_name) VALUES
    (1,'Customer','tenant',NULL,1,'Ikeja'),(2,'Old','state_lawyer','Lagos',NULL,NULL),
    (3,'New','state_lawyer','Lagos',NULL,NULL),(4,'Super Admin','super_admin',NULL,NULL,NULL),
    (5,'Other state','state_lawyer','Kano',NULL,NULL),(6,'New customer','landlord',NULL,1,'Ikeja');
   INSERT INTO platform_lawyers VALUES(2,true,'manual'),(3,true,'application'),(5,true,'application');
   INSERT INTO payments VALUES(1,'lawyer_access_fee','completed',NOW(),NOW()),(6,'lawyer_access_fee','completed',NOW(),NOW());
   INSERT INTO legal_authorizations(property_id,client_user_id,lawyer_user_id,granted_by,status) VALUES
    (NULL,1,2,2,'active'),(9,1,2,1,'active'),(NULL,1,5,1,'active');
   INSERT INTO legal_support_requests VALUES(1,2,NOW()),(6,NULL,NOW());
   INSERT INTO tenancy_adjustment_requests VALUES('grace_period',1,'expired',NOW(),NOW(),NOW()),('grace_period',1,'enabled',NOW(),NULL,NULL);
   INSERT INTO role_state_migration_requests VALUES(2,'approved',NOW(),NOW(),NOW()),(3,'pending',NOW(),NULL,NULL);
  `);
  await db.exec(fs.readFileSync(require.resolve('../migrations/2084_platform_lawyer_transfers.sql'),'utf8'));
  const sql={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
  const state={id:2,user_type:'state_lawyer',assigned_state:'Lagos'};
  const denied={id:5,user_type:'state_lawyer',assigned_state:'Kano'};
  const approver={id:4,user_type:'super_admin'};
  const candidates=await transfers.getCandidates(state,1,sql);
  assert.deepEqual(candidates.lawyers.map(l=>l.id),[3]);
  await assert.rejects(transfers.getCandidates(denied,1,sql),{status:404});
  const proposal=await transfers.propose(state,1,3,'Rebalance assignments',sql);
  await assert.rejects(transfers.propose(state,1,3,'Duplicate',sql),{status:409});
  await assert.rejects(transfers.review(state,proposal.id,'approved','Self review',sql),{status:403});
  assert.equal((await transfers.getCandidates(state,1,sql)).assigned.lawyer_user_id,2);
  await transfers.review(approver,proposal.id,'approved','Verified scope',sql);
  await assert.rejects(transfers.review(approver,proposal.id,'approved','Duplicate',sql),{status:409});
  assert.equal((await transfers.getCandidates(state,1,sql)).assigned.lawyer_user_id,3);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM legal_authorizations WHERE granted_by=1 AND status='active'")).rows[0].n,2);
  assert.equal((await db.query('SELECT assigned_lawyer_id FROM legal_support_requests WHERE client_user_id=1')).rows[0].assigned_lawyer_id,2);
  assert.deepEqual((await db.query('SELECT user_id,link FROM notifications ORDER BY user_id')).rows,[{user_id:2,link:'/lawyer/state'},{user_id:3,link:'/lawyer/state'}]);
  const fresh=await transfers.propose(state,6,2,'First platform assignment',sql);
  await transfers.review(approver,fresh.id,'approved','Available lawyer',sql);
  const metrics=await getClientServiceAnalytics('all',sql);
  assert.equal(metrics.grace.requests,2);
  assert.equal(metrics.grace.applicants,1);
  assert.equal(metrics.grace.granted,1);
  assert.equal(metrics.state_moves.applied,1);
  assert.equal(metrics.platform.approved_applicants,2);
  assert.equal(metrics.lawyer_requests.assigned_clients,1);
  assert.equal(metrics.coverage.assigned_clients,2);
 }finally{await db.close();}
});
