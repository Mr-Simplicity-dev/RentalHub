const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {createService}=require('../../services/whatsappSupportService');

test('saved WhatsApp status transitions work with the real PostgreSQL varchar schema',async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE TABLE support_tickets(id integer PRIMARY KEY,whatsapp_phone varchar(15),whatsapp_mode varchar(20),status varchar(20),resolved_at timestamp,waiting_customer_since timestamptz,updated_at timestamp,whatsapp_last_inbound_at timestamptz,user_id int,assigned_to int,assigned_at timestamp,whatsapp_escalation_stage varchar(20),state text,lga text); INSERT INTO support_tickets VALUES (17,'2348030000000','human','open',NULL,NOW()-INTERVAL '1 hour',NOW(),NOW(),NULL,NULL,NULL,'location','Lagos','Ikeja'); CREATE TABLE users(id int,user_type varchar(40),assigned_state text,assigned_city text,assigned_zone text,is_active boolean,deleted_at timestamp,account_suspended_at timestamp); INSERT INTO users VALUES (10,'lga_support_admin','Lagos','Ikeja',NULL,TRUE,NULL,NULL);");
  const query=db.query.bind(db);
  const events=[];
  const service=createService({db:{query,connect:async()=>({query,release(){}})},audit:async event=>events.push(event),notify:async()=>{}});
  const staff={id:9,user_type:'super_support_admin'};
  const states=[['resolved','paused'],['open','human'],['in_progress','human'],['pending','paused'],['closed','paused'],['open','human']];
  for(const [status,mode] of states){
   const saved=await service.update(staff,17,{status});
   assert.equal(saved.success,true);
   assert.equal(saved.data.status,status);
   assert.equal(saved.data.whatsapp_mode,mode);
   assert.equal(saved.data.whatsapp_phone,undefined);
   const {rows:[record]}=await query('SELECT status,whatsapp_mode,resolved_at FROM support_tickets WHERE id=17');
   assert.equal(record.status,status);
   assert.equal(record.whatsapp_mode,mode);
   assert.equal(Boolean(record.resolved_at),['resolved','closed'].includes(status));
  }
  const assignment=await service.update(staff,17,{assigned_to:10});
  assert.equal(assignment.data.assigned_to,10);
  assert.equal(assignment.data.whatsapp_escalation_stage,'lga');
  assert.equal(events.length,states.length+1);
  await assert.rejects(service.update({id:1,user_type:'tenant'},17,{status:'resolved'}),{status:403});
 }finally{await db.close();}
});
