const {normalizeWhatsAppPhone,nextDeliveryStatus,configuredPhoneNumberIds}=require('../config/utils/whatsappPolicy');
const crypto=require('crypto');
const logger=require('../config/utils/logger');
const {normalizeStateName}=require('../config/utils/stateName');
const {getLocationOptions,normalizeLgaKey}=require('../config/utils/locationDirectory');
const {ZONE_STATES,canonicalZone,zoneForState}=require('../config/utils/territorialZones');
const SENIOR=new Set(['super_admin','super_support_admin']);
const STAFF=new Set([...SENIOR,'state_support_admin','lga_support_admin','zonal_support_admin']);
const STAGE_ROLE={lga:'lga_support_admin',state:'state_support_admin',zonal:'zonal_support_admin',super_support:'super_support_admin',super_admin:'super_admin'};
const ROUTING_STAGES=['lga','state','zonal','super_support','super_admin'];
const ROLE_STAGE=Object.fromEntries(Object.entries(STAGE_ROLE).map(([stage,role])=>[role,stage]));
const AUTO_AUTHOR='Amana RentalHub NG · Automated location prompt';
const WELCOME_LOGO='https://rentalhub.com.ng/whatsapp-support-logo.png';
const WELCOME='*Welcome to Amana RentalHub NG Support.*';
const LOCATION_PROMPT=WELCOME+'\n\nPlease send your State and Local Government Area (LGA) so we can connect you with the right team.\n\nExample: Lagos, Ikeja.';
const LOCATION_RECEIVED=WELCOME+'\n\nThank you for sharing your location. A support agent will help you here.';
const LOCATION_RETRY='Please send both your State and LGA separated by a comma, for example: Lagos, Ikeja. We have not routed your chat yet.';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
function agentLabel(actor){
 if(actor.user_type==='super_admin')return 'Technical Team';
 const firstName=clean(actor.full_name).split(/\s+/)[0].replace(/[^\p{L}\p{M}'’-]/gu,'').slice(0,50);
 return firstName||'Support Agent';
}
const clean=value=>String(value||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();
const optedCommand=text=>['stop','unsubscribe','cancel','end','quit','stop messages'].includes(clean(text).toLowerCase().replace(/[.!]$/,''));
const windowOpen=(last,now=Date.now())=>Number.isFinite(new Date(last).getTime())&&new Date(last).getTime()<=now&&now-new Date(last).getTime()<86400000;
const stateKey=value=>normalizeStateName(value);
const lgaComparisonKey=value=>normalizeLgaKey(value).replace(/-lga$/,'').replace(/[^a-z0-9]/g,'');
const normalizedZoneForState=value=>zoneForState(stateKey(value)==='federal capital territory'?'FCT':value);
const canAccess=(actor,ticket)=>{
 if(!STAFF.has(actor?.user_type))return false;
 if(SENIOR.has(actor.user_type))return true;
 if(!ticket.whatsapp_escalation_stage)return Number(ticket.assigned_to)===Number(actor.id);
 if(STAGE_ROLE[ticket.whatsapp_escalation_stage]!==actor.user_type||!ticket.state)return false;
 if(actor.user_type==='zonal_support_admin'){
  const zone=canonicalZone(actor.assigned_zone);
  return Boolean(zone&&zone===normalizedZoneForState(ticket.state));
 }
 if(stateKey(actor.assigned_state)!==stateKey(ticket.state))return false;
 if(actor.user_type==='lga_support_admin')return lgaComparisonKey(actor.assigned_city)===lgaComparisonKey(ticket.lga||'');
 return actor.user_type==='state_support_admin';
};
const parseLocation=(text,locations)=>{
 const match=clean(text).match(/^([^,;|]+)[,;|]([^,;|]+)$/);
 if(!match)return null;
 const stateInput=stateKey(match[1]);
 const state=(locations||[]).find(item=>stateKey(item.state_name)===stateInput||stateKey(item.state_code)===stateInput||stateKey(item.displayName)===stateInput);
 if(!state)return null;
 const normalizedLga=normalizeLgaKey(match[2]).replace(/-lga$/,'');
 const lgaInput=normalizedLga==='amac'?'municipal-area-council':normalizedLga;
 const lga=(state.lgas||[]).find(item=>normalizeLgaKey(item)===lgaInput);
 return lga?{state:state.state_name,lga}:null;
};
const stateSql=alias=>`CASE WHEN LOWER(TRIM(COALESCE(${alias}.assigned_state,''))) IN ('fct','abuja') THEN 'federal capital territory' ELSE regexp_replace(LOWER(TRIM(COALESCE(${alias}.assigned_state,''))), '\\s+state$', '') END`;
const lgaSql=alias=>`regexp_replace(regexp_replace(LOWER(TRIM(COALESCE(${alias}.assigned_city,''))), '[^a-z0-9]+', '', 'g'), 'lga$', '')`;
const ticketStateSql=alias=>`CASE WHEN LOWER(TRIM(COALESCE(${alias}.state,''))) IN ('fct','abuja') THEN 'federal capital territory' ELSE regexp_replace(LOWER(TRIM(COALESCE(${alias}.state,''))), '\\s+state$', '') END`;
const ticketLgaSql=alias=>`regexp_replace(regexp_replace(LOWER(TRIM(COALESCE(${alias}.lga,''))), '[^a-z0-9]+', '', 'g'), 'lga$', '')`;
const getInboxScope = actor => {
 if(!STAFF.has(actor?.user_type))fail(403,'Support staff access required.');
 const args=[],where=['st.whatsapp_phone IS NOT NULL'];
 if(!SENIOR.has(actor.user_type)){
  const stage=ROLE_STAGE[actor.user_type];
  if(!stage)where.push('FALSE');
  else{
   args.push(stage);where.push('st.whatsapp_escalation_stage=$'+args.length);
   if(stage==='lga'||stage==='state'){
    args.push(stateKey(actor.assigned_state));where.push(ticketStateSql('st')+'=$'+args.length);
    if(stage==='lga'){args.push(lgaComparisonKey(actor.assigned_city));where.push(ticketLgaSql('st')+'=$'+args.length);}
   }else if(stage==='zonal'){
    const zone=canonicalZone(actor.assigned_zone),states=zone?ZONE_STATES[zone].map(stateKey):[];
    if(states.length){args.push(states);where.push(ticketStateSql('st')+'=ANY($'+args.length+'::text[])');}
    else where.push('FALSE');
   }
  }
 }
 return { where, args };
};
async function stageAgents(queryable,ticket,stage){
 const role=STAGE_ROLE[stage];
 if(!role)return[];
 const where=['u.user_type=$1','u.is_active=TRUE','u.deleted_at IS NULL','u.account_suspended_at IS NULL'];
 const args=[role];
 if(stage==='lga'||stage==='state'){
  if(!ticket.state)return[];
  args.push(stateKey(ticket.state));
  where.push(stateSql('u')+'=$'+args.length);
  if(stage==='lga'){
   if(!ticket.lga)return[];
   args.push(lgaComparisonKey(ticket.lga));
   where.push(lgaSql('u')+'=$'+args.length);
  }
 }else if(stage==='zonal'){
  const zone=normalizedZoneForState(ticket.state);
  if(!zone)return[];
  args.push(zone);
  where.push(`LOWER(TRIM(COALESCE(u.assigned_zone,''))) = LOWER(TRIM($${args.length}))`);
 }
 return(await queryable.query(`SELECT u.id,COUNT(st.id)::int AS open_tickets FROM users u LEFT JOIN support_tickets st ON st.assigned_to=u.id AND st.status NOT IN ('resolved','closed') WHERE ${where.join(' AND ')} GROUP BY u.id ORDER BY open_tickets,u.id`,args)).rows;
}
async function assignNextStage(queryable,ticket,startAt=0){
 for(let index=startAt;index<ROUTING_STAGES.length;index++){
  const stage=ROUTING_STAGES[index],agents=await stageAgents(queryable,ticket,stage);
  if(!agents.length)continue;
  const updated=(await queryable.query(`UPDATE support_tickets SET whatsapp_escalation_stage=$2,assigned_to=$3,assigned_at=NOW(),waiting_customer_since=NOW(),handover_count=COALESCE(handover_count,0)+CASE WHEN whatsapp_escalation_stage='location' THEN 0 ELSE 1 END,last_typing_at=NULL,updated_at=NOW() WHERE id=$1 RETURNING *`,[ticket.id,stage,agents[0].id])).rows[0];
  return{ticket:updated,stage,agents};
 }
 const updated=(await queryable.query(`UPDATE support_tickets SET whatsapp_escalation_stage='super_admin',assigned_to=NULL,assigned_at=NOW(),waiting_customer_since=NOW(),last_typing_at=NULL,updated_at=NOW() WHERE id=$1 RETURNING *`,[ticket.id])).rows[0];
 return{ticket:updated,stage:'super_admin',agents:[]};
}
const manualPolicy=(ticket,body,now)=>{
 if(body.human_confirmed!==true||body.purpose!=='support'||body.tag||body.automated||body.campaign_id)fail(400,'Only a manually written support reply is allowed.');
 if(!windowOpen(ticket.whatsapp_last_inbound_at,now))fail(409,'The 24-hour WhatsApp reply window has closed. Ask the customer to message us again. Approved templates are managed separately.');
 if(['resolved','closed'].includes(ticket.status)||ticket.whatsapp_mode!=='human')fail(409,'Open this conversation for human support before replying.');
 const message=clean(body.message);
 if(/\b(discount|promo(?:tion)?(?:s)?|coupon|buy now|limited.time offer|sale ends)\b/i.test(message))fail(400,'Promotions belong in the approved-template marketing workflow.');
 if(!message||message.length>3000)fail(400,'Enter a support reply of 1–3000 characters.');
 return message;
};
const validWhatsAppId=value=>typeof value==='string'&&/^wamid\.[A-Za-z0-9_+=./-]{1,249}$/.test(value);
const readMessageSql=
 `SELECT m.id,m.user_id,m.author_name,m.message,m.is_admin,m.created_at,m.whatsapp_delivery,
         m.whatsapp_media_kind AS media_kind,
         (m.whatsapp_message_id IS NOT NULL AND m.whatsapp_delivery IN ('received','sent','delivered','read')
           AND (m.whatsapp_message_phone_id IS NULL OR m.whatsapp_message_phone_id=$2)) AS can_quote,
         CASE WHEN m.whatsapp_reply_to_message_id IS NOT NULL THEN
           json_build_object('id',q.id,'author_name',q.author_name,'preview',LEFT(q.message,180),'media_kind',q.whatsapp_media_kind)
         END AS quoted_message
    FROM support_ticket_replies m
    LEFT JOIN support_ticket_replies q ON q.ticket_id=m.ticket_id AND q.whatsapp_message_id=m.whatsapp_reply_to_message_id
      AND (m.whatsapp_message_phone_id IS NULL OR q.whatsapp_message_phone_id IS NULL OR m.whatsapp_message_phone_id=q.whatsapp_message_phone_id)
   WHERE m.ticket_id=$1`;
function createService({db,send,sendTyping=async()=>false,notify,audit,env=process.env,now=Date.now,locations=getLocationOptions}){
 const tx=async fn=>{const c=await db.connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}};
 const mask=row=>{const {whatsapp_phone,whatsapp_business_phone_id,...rest}=row;return {...rest,phone_hint:whatsapp_phone?'••••'+whatsapp_phone.slice(-4):'',channel:'whatsapp',identity:row.user_id?'Unique verified phone match; not a signed-in session':'Unidentified WhatsApp customer',window_open:windowOpen(row.whatsapp_last_inbound_at,now()),ai_paused:true};};
 const get=async(actor,id,c=db,lock=false)=>{if(!STAFF.has(actor?.user_type))fail(403,'Support staff access required.');const row=(await c.query('SELECT * FROM support_tickets WHERE id=$1 AND whatsapp_phone IS NOT NULL'+(lock?' FOR UPDATE':''),[id])).rows[0];if(!row||!canAccess(actor,row))fail(404,'Conversation not found.');return row;};
 const alert=async(ticket,replyId)=>{
  let recipients=ticket.whatsapp_escalation_stage==='location'?[]:await stageAgents(db,ticket,ticket.whatsapp_escalation_stage);
  if(!recipients.length)recipients=(await db.query("SELECT id FROM users WHERE user_type IN ('super_support_admin','super_admin') AND is_active=TRUE AND deleted_at IS NULL AND account_suspended_at IS NULL")).rows;
  for(const actor of recipients)await notify(actor.id,'whatsapp_support','WhatsApp support needs attention','A customer sent a support message. Open the protected support inbox.','/admin/whatsapp-support',`wa:inbound:${replyId}`);
 };
 const reserveAutoReply=async(c,ticket,message,branded=false)=>{
  const preference=(await c.query('SELECT opted_out FROM property_alert_whatsapp_preferences WHERE phone=$1',[ticket.whatsapp_phone])).rows[0];
  if(preference?.opted_out)return null;
  const row=(await c.query("INSERT INTO support_ticket_replies(ticket_id,user_id,author_name,message,is_admin,whatsapp_request_id,whatsapp_delivery,whatsapp_message_phone_id) VALUES($1,NULL,$2,$3,TRUE,$4,'sending',$5) RETURNING id",[ticket.id,AUTO_AUTHOR,message,crypto.randomUUID(),ticket.whatsapp_business_phone_id||env.WHATSAPP_PHONE_NUMBER_ID||null])).rows[0];
  await c.query('UPDATE support_tickets SET whatsapp_location_prompted_at=COALESCE(whatsapp_location_prompted_at,NOW()) WHERE id=$1',[ticket.id]);
  return{ticketId:ticket.id,replyId:row.id,phone:ticket.whatsapp_phone,businessPhoneId:ticket.whatsapp_business_phone_id,message,branded};
 };
 const sendAutoReply=async task=>{
  let result;
  try {
    const payload={to:task.phone,businessPhoneId:task.businessPhoneId,message:task.message,callbackData:'arh_support_'+task.replyId};
    result=await send(task.branded?{...payload,imageUrl:WELCOME_LOGO}:payload);
    if(task.branded&&!result.success&&!result.uncertain&&[131052,131053].includes(Number(result.code)))result=await send(payload);
  }
  catch(error){logger.error('WhatsApp location prompt send failed',{code:error.code||'whatsapp_send_error'});result={success:false,uncertain:true};}
  const state=result.success&&result.messageId?'sent':result.uncertain?'uncertain':'failed';
  await db.query("UPDATE support_ticket_replies SET whatsapp_message_id=COALESCE(whatsapp_message_id,$2),whatsapp_delivery=CASE WHEN whatsapp_delivery IN ('read','delivered') OR (whatsapp_delivery='failed' AND $3='sent') THEN whatsapp_delivery ELSE $3 END WHERE id=$1",[task.replyId,result.messageId||null,state]);
 };
 const inbound=async(value,message)=>{
  const phone=normalizeWhatsAppPhone(message.from),timestamp=Number(message.timestamp),id=String(message.id||'');
  if(!phone||!id||id.length>255||!Number.isFinite(timestamp)||timestamp<=0||timestamp*1000>now()+300000)return;
  if(optedCommand(message.text?.body)||['start','subscribe'].includes(clean(message.text?.body).toLowerCase()))return;
  const businessPhoneId=String(value.metadata.phone_number_id);
  const context=message.context;
  const quotedId=!context?.referred_product&&!context?.forwarded&&!context?.frequently_forwarded&&context?.id!==id&&validWhatsAppId(context?.id)?context.id:null;
  const attachment=require('./whatsappSupportMediaService').attachmentFor(message,String(value.metadata.phone_number_id));
  const text=attachment?(attachment.kind==='audio'?'WhatsApp voice or audio message':'WhatsApp video clip'):message.type==='text'?clean(message.text?.body).slice(0,6000):'[Customer sent '+clean(message.type).slice(0,30)+'. This inbox accepts text. Ask the customer to use the secure support form for files.]';
  if(!text)return;
  const result=await tx(async c=>{
   await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['wa:'+phone]);
   const previous=(await c.query('SELECT id,ticket_id FROM support_ticket_replies WHERE whatsapp_message_id=$1',[id])).rows[0];if(previous){const ticket=(await c.query('SELECT * FROM support_tickets WHERE id=$1',[previous.ticket_id])).rows[0];return {ticket,reply:previous,duplicate:true};}
   let ticket=(await c.query('SELECT * FROM support_tickets WHERE whatsapp_phone=$1 FOR UPDATE',[phone])).rows[0];
   const matches=(await c.query("SELECT id FROM users WHERE phone_verified=TRUE AND is_active=TRUE AND deleted_at IS NULL AND user_type IN ('tenant','landlord') AND rentalhub_phone_key(phone)=$1 LIMIT 2",['+'+phone])).rows;
   if(ticket&&ticket.user_id&&(matches.length!==1||Number(matches[0].id)!==Number(ticket.user_id))){await c.query('UPDATE support_tickets SET user_id=NULL WHERE id=$1',[ticket.id]);ticket.user_id=null;}
   if(!ticket){
    ticket=(await c.query("INSERT INTO support_tickets(subject,description,category,whatsapp_phone,user_id,status,whatsapp_mode,whatsapp_escalation_stage) VALUES('WhatsApp support','Customer-initiated WhatsApp support conversation','general',$1,$2,'open','human','location') RETURNING *",[phone,matches.length===1?matches[0].id:null])).rows[0];
   }
   const reply=(await c.query("INSERT INTO support_ticket_replies(ticket_id,user_id,author_name,message,is_admin,whatsapp_message_id,whatsapp_delivery,whatsapp_event_at,whatsapp_media_id,whatsapp_media_kind,whatsapp_media_phone_id,whatsapp_reply_to_message_id,whatsapp_message_phone_id) VALUES($1,NULL,'WhatsApp customer',$2,FALSE,$3,'received',$4,$5,$6,$7,$8,$9) RETURNING id",[ticket.id,text,id,new Date(timestamp*1000),attachment?.id||null,attachment?.kind||null,attachment?.businessPhoneId||null,quotedId,businessPhoneId])).rows[0];
   const inboundAt=new Date(timestamp*1000);
   ticket=(await c.query("UPDATE support_tickets SET whatsapp_last_inbound_at=GREATEST(COALESCE(whatsapp_last_inbound_at,$2),$2),whatsapp_business_phone_id=CASE WHEN whatsapp_last_inbound_at IS NULL OR whatsapp_last_inbound_at<=$2 THEN $3 ELSE whatsapp_business_phone_id END,waiting_customer_since=CASE WHEN status IN ('resolved','closed','pending') THEN $2 ELSE COALESCE(waiting_customer_since,$2) END,status=CASE WHEN status IN ('resolved','closed','pending') THEN 'open' ELSE status END,whatsapp_mode='human',updated_at=NOW() WHERE id=$1 RETURNING *",[ticket.id,inboundAt,String(value.metadata.phone_number_id)])).rows[0];
   let autoReply=null;
   if(ticket.whatsapp_escalation_stage==='location'){
    const location=message.type==='text'?parseLocation(text,await locations()):null;
    if(location){
     ticket=(await c.query('UPDATE support_tickets SET state=$2,lga=$3,updated_at=NOW() WHERE id=$1 RETURNING *',[ticket.id,location.state,location.lga])).rows[0];
     ticket=(await assignNextStage(c,ticket)).ticket;
     if(!ticket.whatsapp_location_prompted_at&&windowOpen(inboundAt,now()))autoReply=await reserveAutoReply(c,ticket,LOCATION_RECEIVED,true);
    }else if(windowOpen(inboundAt,now())&&(!attachment||!ticket.whatsapp_location_prompted_at)){
     autoReply=await reserveAutoReply(c,ticket,ticket.whatsapp_location_prompted_at?LOCATION_RETRY:LOCATION_PROMPT,!ticket.whatsapp_location_prompted_at);
    }
   }
   return {ticket,reply,autoReply};
  });
  if(result){
   await alert(result.ticket,result.reply.id);
   if(!result.duplicate&&result.autoReply)await sendAutoReply(result.autoReply);
  }
 };
 const notifyReply=async(ticketId,replyId)=>{
  const reply=(await db.query('SELECT author_name FROM support_ticket_replies WHERE id=$1',[replyId])).rows[0];
  if(reply?.author_name===AUTO_AUTHOR)return;
  await db.query("UPDATE support_tickets SET updated_at=NOW(),first_response_at=COALESCE(first_response_at,NOW()),waiting_customer_since=CASE WHEN waiting_customer_since<=(SELECT created_at FROM support_ticket_replies WHERE id=$2) THEN NULL ELSE waiting_customer_since END WHERE id=$1",[ticketId,replyId]);
  const ticket=(await db.query('SELECT user_id FROM support_tickets WHERE id=$1',[ticketId])).rows[0];
  if(ticket?.user_id)await notify(ticket.user_id,'ticket_reply','Human support replied','A support agent replied. Open your support conversation.','/support/tickets/'+ticketId,'wa:reply:'+replyId);
 };
 const webhook=async body=>{
  if(body.object!=='whatsapp_business_account')return;
  const phoneNumberIds=configuredPhoneNumberIds(env);
  for(const entry of Array.isArray(body.entry)?body.entry:[])for(const change of Array.isArray(entry.changes)?entry.changes:[]){
   const v=change.value||{};if(change.field!=='messages'||!phoneNumberIds.has(String(v.metadata?.phone_number_id||'')))continue;
   for(const message of Array.isArray(v.messages)?v.messages:[])await inbound(v,message);
   for(const status of Array.isArray(v.statuses)?v.statuses:[]){
    if(!['sent','delivered','read','failed'].includes(status.status)||!status.id)continue;
    const received=await tx(async c=>{const token=/^arh_support_(\d+)$/.exec(String(status.biz_opaque_callback_data||''));const r=(await c.query('SELECT * FROM support_ticket_replies WHERE (whatsapp_message_id=$1 OR (id=$2 AND whatsapp_request_id IS NOT NULL)) AND is_admin=TRUE FOR UPDATE',[String(status.id).slice(0,255),token?Number(token[1]):0])).rows[0];if(r)await c.query('UPDATE support_ticket_replies SET whatsapp_delivery=$2,whatsapp_message_id=COALESCE(whatsapp_message_id,$3) WHERE id=$1',[r.id,nextDeliveryStatus(r.whatsapp_delivery,status.status),status.id]);return r;});if(received&&['sent','delivered','read'].includes(status.status))await notifyReply(received.ticket_id,received.id);
   }
  }
 };
 const list=async(actor,filters={})=>{
  const { where, args } = getInboxScope(actor);
  if(['open','in_progress','pending','resolved','closed'].includes(filters.status)){args.push(filters.status);where.push('st.status=$'+args.length);}
  if(filters.assigned==='me'){args.push(actor.id);where.push('st.assigned_to=$'+args.length);}
  if(filters.q){args.push('%'+clean(filters.q).slice(0,100)+'%');where.push('(st.subject ILIKE $'+args.length+' OR CAST(st.id AS TEXT) ILIKE $'+args.length+')');}
  return (await db.query(`SELECT st.*,u.full_name AS agent_name,(SELECT message FROM support_ticket_replies r WHERE r.ticket_id=st.id ORDER BY r.id DESC LIMIT 1) AS last_message FROM support_tickets st LEFT JOIN users u ON u.id=st.assigned_to WHERE ${where.join(' AND ')} ORDER BY st.updated_at DESC LIMIT 100`,args)).rows.map(mask);
 };
 const messageScope=ticket=>[ticket.id,ticket.whatsapp_business_phone_id||env.WHATSAPP_PHONE_NUMBER_ID||null];
 const history=async(actor,id,before)=>{
  const ticket=await get(actor,id),args=messageScope(ticket);
  const page=/^\d{1,15}$/.test(String(before||''));
  if(page)args.push(String(before));
  const rows=(await db.query(readMessageSql+(page?' AND m.id<$3':'')+' ORDER BY m.id DESC LIMIT 100',args)).rows.reverse();
  return {ticket:mask(ticket),messages:rows,older_cursor:rows.length===100?rows[0].id:null};
 };
 const messageById=async(actor,id,messageId)=>{
  const ticket=await get(actor,id);
  const message=(await db.query(readMessageSql+' AND m.id=$3',[...messageScope(ticket),messageId])).rows[0];
  if(!message)fail(404,'The original WhatsApp message is unavailable.');
  return message;
 };
 const update=async(actor,id,body)=>{
  if(body.status!==undefined&&!['open','in_progress','pending','resolved','closed'].includes(body.status))fail(400,'Choose a valid support status.');
  if(body.assigned_to!==undefined&&body.assigned_to!==null&&(!Number.isSafeInteger(Number(body.assigned_to))||Number(body.assigned_to)<=0))fail(400,'Choose a valid agent.');
  const result=await tx(async c=>{
   const previous=await get(actor,id,c,true);
   let target=null,targetStage=null;
   if(body.assigned_to!==undefined){
    if(!SENIOR.has(actor.user_type))fail(403,'Senior support must assign WhatsApp conversations.');
    target=Number(body.assigned_to)||null;
    if(target){
     const staff=(await c.query("SELECT id,user_type,assigned_state,assigned_city,assigned_zone FROM users WHERE id=$1 AND user_type IN ('super_admin','super_support_admin','state_support_admin','lga_support_admin','zonal_support_admin') AND is_active=TRUE AND deleted_at IS NULL AND account_suspended_at IS NULL",[target])).rows[0];
     if(!staff)fail(400,'Choose an active support agent.');
     targetStage=ROLE_STAGE[staff.user_type];
     if(!SENIOR.has(staff.user_type)&&(!targetStage||!canAccess({...staff,id:target}, {...previous,whatsapp_escalation_stage:targetStage})))fail(400,'Choose an agent assigned to this conversation’s region.');
    }
    await c.query(`UPDATE support_tickets SET assigned_to=$2,whatsapp_escalation_stage=COALESCE($3,whatsapp_escalation_stage),assigned_at=NOW(),waiting_customer_since=CASE WHEN status IN ('open','in_progress') THEN NOW() ELSE waiting_customer_since END,updated_at=NOW() WHERE id=$1`,[id,target,targetStage]);
   }
   if(body.status!==undefined)await c.query("UPDATE support_tickets SET status=$2::varchar,whatsapp_mode=CASE WHEN $2::varchar IN ('closed','resolved','pending') THEN 'paused' ELSE 'human' END,resolved_at=CASE WHEN $2::varchar IN ('closed','resolved') THEN COALESCE(resolved_at,NOW()) ELSE NULL END,waiting_customer_since=CASE WHEN $2::varchar IN ('open','in_progress') AND status IN ('pending','resolved','closed') THEN NOW() ELSE waiting_customer_since END,updated_at=NOW() WHERE id=$1",[id,body.status]);
   const updated=(await c.query('SELECT * FROM support_tickets WHERE id=$1',[id])).rows[0];
   return{ticket:updated,previous,target};
  });
  const {ticket,previous,target}=result;
  if(body.assigned_to!==undefined&&target&&target!==Number(previous.assigned_to))await notify(target,'whatsapp_assignment','WhatsApp support assigned','A WhatsApp conversation was assigned to you.','/admin/whatsapp-support',`wa:assignment:${id}:${target}:${ticket.updated_at}`);
  if(body.status!==undefined&&body.status!==previous.status&&ticket.user_id)await notify(ticket.user_id,'support_status','Support status updated','Your support conversation status changed. Open your support tickets.','/support',`wa:status:${id}:${body.status}:${ticket.updated_at}`);
  await audit({actorId:actor.id,action:'WHATSAPP_SUPPORT_UPDATED',targetType:'support_ticket',targetId:id});
  return{success:true,data:mask(ticket)};
 };
 const typing=async(actor,id)=>{
  const pending=await tx(async c=>{
   const ticket=await get(actor,id,c,true);
   if(!SENIOR.has(actor.user_type)&&Number(ticket.assigned_to)!==Number(actor.id))return null;
   if(!['open','in_progress'].includes(ticket.status)||ticket.whatsapp_mode!=='human'||!windowOpen(ticket.whatsapp_last_inbound_at,now()))return null;
   const lastTyping=new Date(ticket.last_typing_at||0).getTime();
   if(now()-lastTyping<22000)return null;
   const optedOut=(await c.query('SELECT opted_out FROM property_alert_whatsapp_preferences WHERE phone=$1',[ticket.whatsapp_phone])).rows[0]?.opted_out;
   if(optedOut)return null;
   const inboundMessage=(await c.query("SELECT whatsapp_message_id FROM support_ticket_replies WHERE ticket_id=$1 AND whatsapp_delivery='received' AND whatsapp_event_at=$2 AND whatsapp_message_id IS NOT NULL ORDER BY id DESC LIMIT 1",[id,ticket.whatsapp_last_inbound_at])).rows[0];
   if(!inboundMessage)return null;
   await c.query('UPDATE support_tickets SET last_typing_at=NOW() WHERE id=$1',[id]);
   return {messageId:inboundMessage.whatsapp_message_id,businessPhoneId:ticket.whatsapp_business_phone_id};
  });
  if(pending)await sendTyping(pending);
 };
 const reply=async(actor,id,body)=>{
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.request_id||''))fail(400,'A valid retry identifier is required.');
  // Commit the reservation before contacting Meta. An uncertain send is never resent automatically.
  const reserved=await tx(async c=>{
   const ticket=await get(actor,id,c,true);
   const old=(await c.query('SELECT id,whatsapp_delivery FROM support_ticket_replies WHERE ticket_id=$1 AND whatsapp_request_id=$2',[id,body.request_id])).rows[0];
   if(old)return {old};
   const text=manualPolicy(ticket,body,now());
   const opt=(await c.query('SELECT opted_out FROM property_alert_whatsapp_preferences WHERE phone=$1',[ticket.whatsapp_phone])).rows[0];
   if(opt?.opted_out)fail(409,'This customer opted out of WhatsApp messages.');
   const businessPhoneId=ticket.whatsapp_business_phone_id||env.WHATSAPP_PHONE_NUMBER_ID||null;
   let quotedId=null;
   if(body.reply_to_id!==undefined&&body.reply_to_id!==null){
    const targetId=typeof body.reply_to_id==='number'||typeof body.reply_to_id==='string'?String(body.reply_to_id):'';
    if(!/^\d{1,15}$/.test(targetId)||Number(targetId)<=0)fail(400,'Choose a valid WhatsApp message to quote.');
    const parent=(await c.query("SELECT whatsapp_message_id FROM support_ticket_replies WHERE ticket_id=$1 AND id=$2 AND whatsapp_delivery IN ('received','sent','delivered','read') AND (whatsapp_message_phone_id IS NULL OR whatsapp_message_phone_id=$3)",[id,targetId,businessPhoneId])).rows[0];
    if(!validWhatsAppId(parent?.whatsapp_message_id))fail(409,'That message is unavailable for a quoted reply.');
    quotedId=parent.whatsapp_message_id;
   }
   const author=agentLabel(actor);
   const row=(await c.query("INSERT INTO support_ticket_replies(ticket_id,user_id,author_name,message,is_admin,whatsapp_request_id,whatsapp_delivery,whatsapp_reply_to_message_id,whatsapp_message_phone_id) VALUES($1,$2,$3,$4,TRUE,$5,'sending',$6,$7) RETURNING id",[id,actor.id,author,text,body.request_id,quotedId,businessPhoneId])).rows[0];
   return {ticket,author,text,row,quotedId,businessPhoneId};
  });
  if(reserved.old&&['sent','delivered','read'].includes(reserved.old.whatsapp_delivery))await notifyReply(id,reserved.old.id);
  if(reserved.old)return{success:reserved.old.whatsapp_delivery==='sent'||reserved.old.whatsapp_delivery==='delivered'||reserved.old.whatsapp_delivery==='read',data:reserved.old,replayed:true,message:'This send was already recorded. Check its delivery status before composing another reply.'};
  const {ticket,author,text,row,quotedId,businessPhoneId}=reserved;let result;
  try{result=await send({to:ticket.whatsapp_phone,businessPhoneId,replyToMessageId:quotedId,message:'*'+author+' · Amana RentalHub NG Support*\n\n'+text,callbackData:'arh_support_'+row.id});}catch{result={success:false,uncertain:true};}
  const state=result.success&&result.messageId?'sent':result.uncertain?'uncertain':'failed';
  const persisted=await db.query("UPDATE support_ticket_replies SET whatsapp_message_id=COALESCE(whatsapp_message_id,$2),whatsapp_delivery=CASE WHEN whatsapp_delivery IN ('read','delivered') OR (whatsapp_delivery='failed' AND $3='sent') THEN whatsapp_delivery ELSE $3 END WHERE id=$1 RETURNING whatsapp_delivery",[row.id,result.messageId||null,state]);
  const actualState=persisted.rows[0]?.whatsapp_delivery||state;
  if(['sent','delivered','read'].includes(actualState))await notifyReply(id,row.id);
  await audit({actorId:actor.id,action:'WHATSAPP_HUMAN_REPLY_'+actualState.toUpperCase(),targetType:'support_ticket',targetId:id});
  return{success:['sent','delivered','read'].includes(actualState),data:{id:row.id,whatsapp_delivery:actualState},message:actualState==='uncertain'?'Delivery is uncertain. Check history before sending anything again.':actualState==='failed'?'WhatsApp did not accept this reply. Check configuration and window before a new send.':undefined};
 };
 return{webhook,list,history,messageById,update,reply,typing};
}
let instance;
const getService=()=>instance||(instance=createService({db:require('../config/middleware/database'),send:require('../config/utils/whatsappService').sendWhatsAppText,sendTyping:require('../config/utils/whatsappService').sendWhatsAppTyping,notify:(...args)=>require('../config/utils/notificationService').createNotification(...args),audit:require('../config/utils/auditLogger').logAction}));
module.exports={createService,getInboxScope,windowOpen,manualPolicy,canAccess,optedCommand,parseLocation,STAFF,ROUTING_STAGES,stageAgents,assignNextStage,...Object.fromEntries(['webhook','list','history','messageById','update','reply','typing'].map(name=>[name,(...args)=>getService()[name](...args)]))};
