const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {createCallService,audioSdp}=require('../../services/whatsappSupportCallService');
const {attachmentFor,getAttachment,metaMediaUrl}=require('../../services/whatsappSupportMediaService');

const migration=fs.readFileSync(path.join(__dirname,'../../migrations/2079_whatsapp_support_media_and_calls.sql'),'utf8');
const agent={id:1,user_type:'lga_support_admin',assigned_state:'Lagos',assigned_city:'Ikeja'};
const senior={id:2,user_type:'super_admin'};
const offer='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
const answer=offer+'a=candidate:1 1 UDP 2122194687 192.0.2.2 3478 typ host\r\n';
const metaId='123456789';
function event(call,phone=metaId){
  return {object:'whatsapp_business_account',entry:[{id:'123',changes:[{
    field:'calls',value:{metadata:{phone_number_id:phone},calls:[call]}
  }]}]};
}
async function loadFixture(){
  const db=new PGlite();
  await db.exec("CREATE TABLE users(id integer PRIMARY KEY); INSERT INTO users VALUES(1),(2); CREATE TABLE support_tickets(id integer PRIMARY KEY,whatsapp_phone text,whatsapp_business_phone_id text,assigned_to int,whatsapp_escalation_stage text,state text,lga text); INSERT INTO support_tickets VALUES(17,'2348030000000','123456789',1,'lga','Lagos','Ikeja'); CREATE TABLE support_ticket_replies(id serial PRIMARY KEY);");
  await db.exec(migration);
  await db.exec(migration);
  const steps=[];
  const result=createCallService({query:db.query.bind(db),action:async(_row,step)=>steps.push(step),env:{WHATSAPP_PHONE_NUMBER_ID:metaId}});
  return {db,steps,service:result};
}
test('only one authorized agent can claim, prepare, accept and end an inbound voice call',async()=>{
  const {db,steps,service}=await loadFixture();
  try{
    const call={id:'wacid.test_1',event:'connect',from:'2348030000000',direction:'USER_INITIATED',session:{sdp_type:'offer',sdp:offer},timestamp:String(Math.floor(Date.now()/1000))};
    await service.webhook(event(call,'0000'));
    assert.equal((await service.list(agent)).length,0);
    await service.webhook(event(call));
    await service.webhook(event(call));
    const [ring]=await service.list(agent);
    assert.equal(ring.status,'ringing');
    assert.equal(ring.offer,undefined);
    await assert.rejects(service.claim({...agent,assigned_state:'Kaduna'},ring.id),{status:404});
    const claims=await Promise.allSettled([service.claim(agent,ring.id),service.claim(senior,ring.id)]);
    assert.equal(claims.filter(x=>x.status==='fulfilled').length,1);
    const winner=claims[0].status==='fulfilled'?agent:senior;
    const claim=claims.find(x=>x.status==='fulfilled').value;
    assert.match(claim.token,/^[a-f0-9]{48}$/);
    await assert.rejects(service.accept(winner,ring.id,claim.token,answer),{status:409});
    await service.prepare(winner,ring.id,claim.token,answer);
    await assert.rejects(service.accept(winner,ring.id,claim.token,answer+'a=x-test:changed\r\n'),{status:409});
    await service.accept(winner,ring.id,claim.token,answer);
    assert.equal((await service.list(winner))[0].status,'answered');
    await service.finish(winner,ring.id,claim.token);
    await service.webhook(event(call));
    assert.equal((await service.list(winner)).length,0);
    assert.deepEqual(steps,['pre_accept','accept','terminate']);
  }finally{await db.close();}
});
test('caller hangup beats a late connect, and video-only SDP is rejected',async()=>{
  const {db,service}=await loadFixture();
  try{
    assert.equal(audioSdp('v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n'),false);
    const call={id:'wacid.early_end',from:'2348030000000',direction:'USER_INITIATED',timestamp:String(Math.floor(Date.now()/1000))};
    await service.webhook(event({...call,event:'terminate'}));
    await service.webhook(event({...call,event:'connect',session:{sdp_type:'offer',sdp:offer}}));
    assert.equal((await service.list(senior)).length,0);
  }finally{await db.close();}
});
test('media playback uses an authenticated Meta URL after conversation-level authorization',async()=>{
  const media={id:'456',mime_type:'audio/mpeg',url:'https://lookaside.fbsbx.com/whatsapp_business/test',file_size:4};
  const item={whatsapp_media_id:media.id,whatsapp_media_kind:'audio',whatsapp_media_phone_id:metaId};
  const ticket={id:17,assigned_to:1,whatsapp_escalation_stage:'lga',state:'Lagos',lga:'Ikeja'};
  const query=async sql=>({rows:[sql.includes('support_tickets')?ticket:item]});
  const urls=[];
  const request=async (url,options)=>{
    urls.push(String(url));
    assert.equal(options.redirect,'error');
    return urls.length===1?new Response(JSON.stringify(media)):new Response('test',{headers:{'Content-Type':'audio/mpeg'}});
  };
  const deps={query,request,env:{WHATSAPP_META_TOKEN:'mock',WHATSAPP_PHONE_NUMBER_ID:metaId}};
  await assert.rejects(getAttachment({...agent,assigned_city:'Alimosho'},17,1,deps),{status:404});
  assert.equal(urls.length,0);
  const result=await getAttachment(agent,17,1,deps);
  assert.equal(result.mime,'audio/mpeg');
  assert.equal(result.content.toString(),'test');
  assert.equal(urls.length,2);
  assert.equal(metaMediaUrl('https://lookaside.fbsbx.com.example.org/'),null);
  assert.equal(metaMediaUrl('http://lookaside.fbsbx.com/'),null);
  assert.deepEqual(attachmentFor({type:'audio',audio:{id:'456',mime_type:'audio/ogg; codecs=opus'}},metaId),{id:'456',kind:'audio',businessPhoneId:metaId});
});
