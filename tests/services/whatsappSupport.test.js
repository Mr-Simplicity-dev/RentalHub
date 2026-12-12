const {test}=require('node:test'),assert=require('node:assert/strict');
const {createService,windowOpen,manualPolicy,canAccess,optedCommand,parseLocation,ROUTING_STAGES,assignNextStage}=require('../../services/whatsappSupportService');
const {WHATSAPP_ESCALATION_SECONDS}=require('../../services/supportResponseMonitor');
const NOW=Date.parse('2026-11-12T09:00:00Z'),senior={id:7,user_type:'super_support_admin'},agent={id:8,full_name:'Amina Support',user_type:'lga_support_admin',assigned_state:'Lagos',assigned_city:'Ikeja'};
const body={request_id:'34c9d2c4-34d8-4fa2-8a0d-57a4f830c285',message:'Please open Payment History and share the transaction reference.',human_confirmed:true,purpose:'support'};
const locations=[{state_name:'Lagos',state_code:'lagos',displayName:'Lagos',lgas:['Ikeja']},{state_name:'FCT',state_code:'fct',displayName:'Abuja',lgas:['Municipal Area Council','Bwari']}];
function fixture({matches=[{id:44}],optedOut=false,ticket:initial,phoneIds=['expected'],initialStage='lga'}={}){
 let ticket=initial||null,serial=0;const replies=[],calls=[],notifications=new Map(),sent=[],audits=[],typingEvents=[];
 const query=async(sql,args=[])=>{calls.push({sql,args});const rows=[];
  if(/^(BEGIN|COMMIT|ROLLBACK)|pg_advisory_xact_lock/.test(sql))return{rows};
  if(sql.startsWith('SELECT id,ticket_id FROM support_ticket_replies'))return{rows:replies.filter(r=>r.whatsapp_message_id===args[0])};
  if(sql.startsWith('SELECT author_name FROM support_ticket_replies'))return{rows:replies.filter(r=>r.id===args[0])};
  if(sql.startsWith('SELECT * FROM support_ticket_replies WHERE (whatsapp_message_id=$1'))return{rows:replies.filter(r=>r.whatsapp_message_id===args[0]||r.id===args[1])};
  if(sql.startsWith('SELECT id FROM users WHERE phone_verified')){assert.equal(args[0],'+2348030000000');return{rows:matches};}
  if(sql.startsWith('SELECT opted_out FROM property_alert_whatsapp_preferences'))return{rows:[{opted_out:optedOut}]};
  if(sql.startsWith('SELECT id FROM users WHERE user_type'))return{rows:[senior]};
  if(sql.startsWith('SELECT u.id,COUNT(st.id)'))return{rows:[{id:8,open_tickets:0}]};
  if(sql.startsWith('SELECT * FROM support_tickets'))return{rows:ticket&&(!sql.includes('whatsapp_phone=$1')||ticket.whatsapp_phone===args[0])?[{...ticket}]:[]};
  if(sql.startsWith('INSERT INTO support_tickets')){ticket={id:1,whatsapp_phone:args[0],user_id:args[1],status:'open',whatsapp_mode:'human',assigned_to:initialStage==='lga'?8:null,whatsapp_escalation_stage:initialStage,state:initialStage==='location'?null:'Lagos',lga:initialStage==='location'?null:'Ikeja',updated_at:'stamp'};return{rows:[{...ticket}]};}
  if(sql.startsWith('INSERT INTO support_ticket_replies')){const inbound=sql.includes("'WhatsApp customer'");const prompt=args[1]==='Amana RentalHub NG · Automated location prompt';const r=inbound?{id:++serial,ticket_id:args[0],message:args[1],whatsapp_message_id:args[2],whatsapp_reply_to_message_id:args[7],whatsapp_message_phone_id:args[8],is_admin:false,whatsapp_delivery:'received'}:prompt?{id:++serial,ticket_id:args[0],author_name:args[1],message:args[2],whatsapp_request_id:args[3],is_admin:true,whatsapp_delivery:'sending'}:{id:++serial,ticket_id:args[0],user_id:args[1],author_name:args[2],message:args[3],whatsapp_request_id:args[4],whatsapp_reply_to_message_id:args[5],whatsapp_message_phone_id:args[6],is_admin:true,whatsapp_delivery:'sending'};replies.push(r);return{rows:[r]};}
  if(sql.startsWith('UPDATE support_tickets SET whatsapp_last_inbound_at')){ticket.whatsapp_last_inbound_at=args[1];ticket.whatsapp_business_phone_id=args[2];ticket.waiting_customer_since=args[1];return{rows:[{...ticket}]};}
  if(sql.startsWith('UPDATE support_tickets SET state=$2')){ticket.state=args[1];ticket.lga=args[2];return{rows:[{...ticket}]};}
  if(sql.startsWith('UPDATE support_tickets SET whatsapp_escalation_stage=$2')){ticket.whatsapp_escalation_stage=args[1];ticket.assigned_to=args[2];ticket.assigned_at=new Date(NOW);ticket.waiting_customer_since=new Date(NOW);ticket.handover_count=0;return{rows:[{...ticket}]};}
  if(sql.startsWith("UPDATE support_tickets SET whatsapp_escalation_stage='super_admin'")){ticket.whatsapp_escalation_stage='super_admin';ticket.assigned_to=null;return{rows:[{...ticket}]};}
  if(sql.startsWith('UPDATE support_tickets SET whatsapp_location_prompted_at')){ticket.whatsapp_location_prompted_at=new Date(NOW);return{rows};}
  if(sql.startsWith('SELECT whatsapp_message_id FROM')&&sql.includes('AND id=$2'))return {rows:replies.filter(r=>r.ticket_id===args[0]&&r.id===Number(args[1])&&(!r.whatsapp_message_phone_id||r.whatsapp_message_phone_id===args[2]))};
  if(sql.startsWith('SELECT whatsapp_message_id FROM'))return{rows:replies.filter(r=>!r.is_admin).slice(-1)};
  if(sql.startsWith('UPDATE support_tickets SET last_typing_at')){ticket.last_typing_at=new Date(NOW);return{rows};}
  if(sql.startsWith('SELECT id,whatsapp_delivery'))return{rows:replies.filter(r=>r.ticket_id===args[0]&&r.whatsapp_request_id===args[1])};
  if(sql.startsWith('SELECT opted_out'))return{rows:[{opted_out:optedOut}]};
  if(sql.startsWith('UPDATE support_ticket_replies SET whatsapp_message_id=COALESCE')){const r=replies.find(r=>r.id===args[0]);r.whatsapp_message_id=args[1];r.whatsapp_delivery=args[2];return{rows};}
  if(sql.startsWith('UPDATE support_ticket_replies SET whatsapp_delivery=$2')){const r=replies.find(r=>r.id===args[0]);r.whatsapp_delivery=args[1];r.whatsapp_message_id=args[2];return{rows};}
  if(sql.startsWith('UPDATE support_tickets SET updated_at'))return{rows};
  if(sql.startsWith('SELECT user_id FROM support_tickets'))return{rows:ticket?[ticket]:[]};
  if(sql.startsWith('SELECT m.id'))return {rows:replies.filter(r=>r.ticket_id===args[0]&&(!sql.includes('AND m.id=$3')||r.id===Number(args[2]))).slice().reverse().map(r=>{const q=replies.find(p=>p.ticket_id===r.ticket_id&&p.whatsapp_message_id===r.whatsapp_reply_to_message_id);return {...r,quoted_message:r.whatsapp_reply_to_message_id?{id:q?.id||null,preview:q?.message||null}:null};})};
  if(sql.startsWith('SELECT st.*'))return{rows:ticket?[ticket]:[]};
  throw Error('Unexpected query: '+sql);
 };
 const db={query,connect:async()=>({query,release(){}})};
 const service=createService({db,now:()=>NOW,locations:async()=>locations,env:{WHATSAPP_PHONE_NUMBER_ID:phoneIds[0],WHATSAPP_PHONE_NUMBER_IDS:phoneIds.join(',')},send:async x=>{sent.push(x);return{success:true,messageId:'out'+sent.length};},sendTyping:async x=>{typingEvents.push(x);return true;},notify:async(...x)=>notifications.set(x[0]+':'+x[5],x),audit:async x=>audits.push(x)});
 const incoming=(id='in1',number='expected',text='I need a human to help with payment',context)=>service.webhook({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:number},messages:[{id,from:'2348030000000',timestamp:String(NOW/1000),type:'text',text:{body:text},context}]}}]}]});
 return {service,incoming,replies,notifications,sent,calls,audits,typingEvents,get ticket(){return ticket;}};
}
test('WhatsApp window is strictly 24 hours; future timestamps and app messages do not open it',()=>{assert.equal(windowOpen(NOW-86399999,NOW),true);assert.equal(windowOpen(NOW-86400000,NOW),false);assert.equal(windowOpen(NOW+1,NOW),false);assert.equal(windowOpen(undefined,NOW),false);});
test('Unanswered WhatsApp chats escalate through the requested tiers every ten minutes',()=>{assert.equal(WHATSAPP_ESCALATION_SECONDS,600);assert.deepEqual(ROUTING_STAGES,['lga','state','zonal','super_support','super_admin']);});
test('Escalation skips unstaffed tiers but preserves the agreed order',async()=>{const roles=[];const ticket={id:99,state:'Lagos',lga:'Ikeja',whatsapp_escalation_stage:'lga',handover_count:0};const db={query:async(sql,args=[])=>{if(sql.startsWith('SELECT u.id,COUNT(st.id)')){roles.push(args[0]);return{rows:args[0]==='zonal_support_admin'?[{id:21,open_tickets:0}]:[]};}if(sql.startsWith('UPDATE support_tickets SET whatsapp_escalation_stage=$2'))return{rows:[{...ticket,whatsapp_escalation_stage:args[1],assigned_to:args[2],handover_count:1}]};throw Error('Unexpected query: '+sql);}};const next=await assignNextStage(db,ticket,1);assert.deepEqual(roles,['state_support_admin','zonal_support_admin']);assert.equal(next.stage,'zonal');assert.equal(next.ticket.assigned_to,21);});
test('Only super roles or an assigned regional team can read a WhatsApp conversation',()=>{const t={assigned_to:8};assert.equal(canAccess(senior,t),true);assert.equal(canAccess(agent,t),true);assert.equal(canAccess({...agent,id:9},t),false);assert.equal(canAccess({id:8,user_type:'tenant'},t),false);assert.equal(canAccess({id:8,user_type:'financial_admin'},t),false);});
test('Regional WhatsApp visibility follows the active escalation tier and geographic scope',()=>{const lga={whatsapp_escalation_stage:'lga',state:'Lagos',lga:'Ikeja'},state={...lga,whatsapp_escalation_stage:'state'},zone={...lga,state:'FCT',whatsapp_escalation_stage:'zonal'},multiWordLga={whatsapp_escalation_stage:'lga',state:'Kaduna',lga:'Kaduna North'};assert.equal(canAccess(agent,lga),true);assert.equal(canAccess(agent,state),false);assert.equal(canAccess({...agent,user_type:'state_support_admin'},state),true);assert.equal(canAccess({...agent,user_type:'lga_support_admin',assigned_city:'Surulere'},lga),false);assert.equal(canAccess({...agent,user_type:'lga_support_admin',assigned_state:'Kaduna',assigned_city:'Kaduna North'},multiWordLga),true);assert.equal(canAccess({...agent,user_type:'zonal_support_admin',assigned_zone:'North Central'},zone),true);assert.equal(canAccess({...agent,user_type:'zonal_support_admin',assigned_zone:'South West'},zone),false);assert.equal(canAccess({id:9,user_type:'super_admin'},lga),true);});
test('Manual policy rejects automation, tags and marketing payloads',()=>{const t={whatsapp_last_inbound_at:new Date(NOW-1000),status:'open',whatsapp_mode:'human'};for(const extra of [{human_confirmed:false},{purpose:'marketing'},{automated:true},{tag:'HUMAN_AGENT'},{campaign_id:1},{message:'Buy now with a discount'}])assert.throws(()=>manualPolicy(t,{...body,...extra},NOW));assert.equal(manualPolicy(t,body,NOW),body.message);});
test('Paused or closed conversations cannot send replies',()=>{for(const extra of [{whatsapp_mode:'paused'},{status:'closed'},{whatsapp_last_inbound_at:new Date(NOW-86400000)}])assert.throws(()=>manualPolicy({status:'open',whatsapp_mode:'human',whatsapp_last_inbound_at:new Date(NOW),...extra},body,NOW));});
test('Incoming customer message reuses support tickets; duplicates do not create extra replies or notifications',async()=>{const f=fixture();await f.incoming();await f.incoming();assert.equal(f.replies.length,1);assert.equal(f.notifications.size,1);assert.equal(f.ticket.user_id,44);assert.equal(f.sent.length,0);assert.equal(f.ticket.whatsapp_mode,'human');});
test('Only the configured WhatsApp phone ID is processed',async()=>{const f=fixture();await f.incoming('in1','other');assert.equal(f.ticket,null);assert.equal(f.replies.length,0);});
test('All configured WhatsApp phone IDs are processed while unknown IDs are ignored',async()=>{const f=fixture({phoneIds:['first','second','third']});await f.incoming('in-first','first');await f.incoming('in-second','second');await f.incoming('in-third','third');await f.incoming('in-other','other');assert.equal(f.replies.length,3);assert.equal(f.notifications.size,3);});
test('A new WhatsApp conversation prompts for state and LGA exactly once and records the automated author',async()=>{const f=fixture({initialStage:'location'});await f.incoming();await f.incoming();assert.equal(f.replies.length,2);assert.equal(f.sent.length,1);assert.match(f.sent[0].message,/Welcome to Amana RentalHub NG Support/);assert.match(f.sent[0].message,/State and Local Government Area/);assert.equal(f.sent[0].imageUrl,'https://rentalhub.com.ng/whatsapp-support-logo.png');assert.equal(f.replies[1].author_name,'Amana RentalHub NG · Automated location prompt');assert.equal(f.ticket.whatsapp_escalation_stage,'location');});
test('A delivered location prompt is not counted as a human support response',async()=>{const f=fixture({initialStage:'location'});await f.incoming();const waiting=f.ticket.waiting_customer_since;await f.service.webhook({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'expected'},messages:[],statuses:[{id:'out1',status:'delivered',biz_opaque_callback_data:'arh_support_2'}]}}]}]});assert.equal(f.ticket.first_response_at,undefined);assert.equal(f.ticket.waiting_customer_since,waiting);});
test('A valid state and LGA response routes the conversation to the matching LGA tier',async()=>{const f=fixture({initialStage:'location'});await f.incoming('first','expected','I need help');await f.incoming('location','expected','Lagos, Ikeja');assert.equal(f.ticket.state,'Lagos');assert.equal(f.ticket.lga,'Ikeja');assert.equal(f.ticket.whatsapp_escalation_stage,'lga');assert.equal(f.ticket.assigned_to,8);assert.equal(f.sent.length,1);assert.deepEqual(parseLocation('Abuja, AMAC',locations),{state:'FCT',lga:'Municipal Area Council'});assert.deepEqual(parseLocation('Lagos, Ikeja LGA',locations),{state:'Lagos',lga:'Ikeja'});});
test('Invalid location responses are not routed and receive format guidance',async()=>{const f=fixture({initialStage:'location'});await f.incoming('first','expected','I need help');await f.incoming('bad-location','expected','Lagos, Not a real LGA');assert.equal(f.ticket.whatsapp_escalation_stage,'location');assert.equal(f.ticket.state,null);assert.equal(f.sent.length,2);assert.match(f.sent[1].message,/separated by a comma/);});
test('Ambiguous verified-phone matches stay unidentified',async()=>{const f=fixture({matches:[{id:44},{id:45}]});await f.incoming();assert.equal(f.ticket.user_id,null);});
test('Unverified or unknown phone stays unidentified',async()=>{const f=fixture({matches:[]});await f.incoming();assert.equal(f.ticket.user_id,null);});
test('STOP and subscription commands do not create support conversations or auto replies',async()=>{for(const text of ['STOP','unsubscribe!','START']){const f=fixture();await f.incoming('in1','expected',text);assert.equal(f.ticket,null);assert.equal(f.sent.length,0);}assert.equal(optedCommand('Stop messages.'),true);});
test('Authorised manual reply uses the existing WhatsApp sender and records the staff author',async()=>{const f=fixture();await f.incoming();const r=await f.service.reply(agent,1,body);assert.equal(r.success,true);assert.equal(f.sent.length,1);assert.match(f.sent[0].message,/^\*Amina · Amana RentalHub NG Support\*/);assert.match(f.sent[0].callbackData,/^arh_support_/);assert.equal(f.replies[1].author_name,'Amina');assert.equal(f.audits[0].action,'WHATSAPP_HUMAN_REPLY_SENT');});
test('Retrying the same send cannot send twice',async()=>{const f=fixture();await f.incoming();await f.service.reply(agent,1,body);const r=await f.service.reply(agent,1,body);assert.equal(f.sent.length,1);assert.equal(r.replayed,true);});
test('Opted out customers cannot receive manual messages',async()=>{const f=fixture({optedOut:true});await f.incoming();await assert.rejects(f.service.reply(agent,1,body),/opted out/);assert.equal(f.sent.length,0);});
test('Another customer cannot list or read WhatsApp support',async()=>{const f=fixture();await f.incoming();await assert.rejects(f.service.list({id:44,user_type:'tenant'}),/staff access/);await assert.rejects(f.service.history({id:44,user_type:'tenant'},1),/staff access/);});
test('Staff response payload masks phone and identifies AI as paused',async()=>{const f=fixture();await f.incoming();const r=await f.service.history(agent,1);assert.equal(r.ticket.whatsapp_phone,undefined);assert.equal(r.ticket.phone_hint,'••••0000');assert.equal(r.ticket.ai_paused,true);assert.equal(r.ticket.window_open,true);});

test('The real notification helper skips push dispatch when a deduplication key already exists',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');let pushes=0,inserts=0;const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../../config/utils/notificationService'),'utf8'),{module,exports:module.exports,process:{env:{NODE_ENV:"test"}},console,Promise,Number,String,Math,require:name=>name.includes('database')?{query:async(sql,args)=>{assert.match(sql,/ON CONFLICT/);assert.equal(args[5],'wa:inbound:4');return{rows:inserts++===0?[{id:1}]:[]};}}:name.includes('notificationDelivery')?{deliverNotification:async()=>{pushes++;}}:name.includes('pushNotificationService')?{sendPushToUser:async()=>{pushes++;}}:name.includes('unreadActivityService')?{getPushBadgeCount:async()=>1}:name.includes('logger')?{warn(){},error(){}}:(()=>{throw Error(name);})()});
 const args=[44,'whatsapp_support','Support','New reply','/support','wa:inbound:4'];await module.exports.createNotification(...args);await module.exports.createNotification(...args);assert.equal(pushes,1);
});

test('Super Admin replies identify the Technical Team and use the receiving business line',async()=>{
 const f=fixture({phoneIds:['main','second']});await f.incoming('in1','second');
 await f.service.reply({...senior,user_type:'super_admin',full_name:'Private Name'},1,body);
 assert.equal(f.sent[0].businessPhoneId,'second');assert.match(f.sent[0].message,/^\*Technical Team ·/);assert.doesNotMatch(f.sent[0].message,/Private Name/);
});
test('WhatsApp typing uses the last inbound message and is rate limited across requests',async()=>{
 const f=fixture({phoneIds:['main','second']});await f.incoming('in1','second');
 await f.service.typing(senior,1);await f.service.typing(senior,1);
 assert.deepEqual(f.typingEvents,[{messageId:'in1',businessPhoneId:'second'}]);
 assert.equal(f.sent.length,0);await assert.rejects(f.service.typing({id:2,user_type:'tenant'},1),/staff access/);
});

test('incoming quotes retain their link if the original message arrives later',async()=>{
 const f=fixture();await f.incoming('wamid.reply','expected','Please check this',{id:'wamid.original'});
 assert.equal((await f.service.history(senior,1)).messages[0].quoted_message.id,null);
 await f.incoming('wamid.original','expected','Earlier request');
 const result=await f.service.history(senior,1);
 assert.equal(result.messages[0].quoted_message.preview,'Earlier request');
 assert.equal((await f.service.messageById(senior,1,2)).message,'Earlier request');
});
test('an agent can quote a message on the same business number and send it only once',async()=>{
 const f=fixture({phoneIds:['first','second']});await f.incoming('wamid.original','first');
 await assert.rejects(f.service.reply(agent,1,{...body,reply_to_id:999}),{status:409});
 await f.incoming('wamid.new','second');
 await assert.rejects(f.service.reply(agent,1,{...body,reply_to_id:1}),{status:409});
 await f.service.reply(agent,1,{...body,reply_to_id:2});
 await f.service.reply(agent,1,{...body,reply_to_id:2});
 assert.equal(f.sent.length,1);assert.equal(f.sent[0].replyToMessageId,'wamid.new');
 assert.equal(f.replies.at(-1).whatsapp_reply_to_message_id,'wamid.new');
});
