const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {createService}=require('../../services/whatsappSupportService');

test('quoted history reveals only originals in the same conversation and on the same business number',async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE TABLE support_tickets(id int,whatsapp_phone text,whatsapp_business_phone_id text); INSERT INTO support_tickets VALUES(1,'2348030000000','first'); CREATE TABLE support_ticket_replies(id int,ticket_id int,user_id int,author_name text,message text,is_admin bool,created_at timestamp DEFAULT NOW(),whatsapp_delivery text,whatsapp_message_id text,whatsapp_media_kind text);");
  const migration=fs.readFileSync(path.join(__dirname,'../../migrations/2080_whatsapp_quoted_replies.sql'),'utf8');
  await db.exec(migration);
  await db.exec(migration);
  await db.exec("INSERT INTO support_ticket_replies(id,ticket_id,author_name,message,whatsapp_message_id,whatsapp_reply_to_message_id,whatsapp_message_phone_id,whatsapp_delivery) VALUES (10,1,'Customer','Earlier request','wamid.same',NULL,'first','received'),(11,1,'Customer','Follow up','wamid.reply','wamid.same','first','received'),(12,2,'Another customer','Private other ticket','wamid.other',NULL,'first','received'),(13,1,'Customer','Invalid link','wamid.invalid','wamid.other','first','received'),(14,1,'Customer','Other number','wamid.number','wamid.same','second','received');");
  const service=createService({db:{query:db.query.bind(db)},env:{WHATSAPP_PHONE_NUMBER_ID:'first'}});
  const agent={id:1,user_type:'super_support_admin'};
  const result=await service.history(agent,1);
  const quote=result.messages.find(message=>message.id===11);
  assert.equal(quote.quoted_message.id,10);
  assert.equal(quote.quoted_message.preview,'Earlier request');
  assert.equal(quote.whatsapp_message_id,undefined);
  assert.equal(result.messages.find(message=>message.id===13).quoted_message.id,null);
  assert.equal(result.messages.find(message=>message.id===14).quoted_message.id,null);
  assert.equal(result.messages.find(message=>message.id===14).can_quote,false);
  assert.equal((await service.messageById(agent,1,10)).message,'Earlier request');
  await assert.rejects(service.messageById(agent,1,12),{status:404});
 }finally{await db.close();}
});
