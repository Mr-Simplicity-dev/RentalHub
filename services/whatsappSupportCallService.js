const crypto=require('node:crypto');
const db=require('../config/middleware/database');
const {canAccess,STAFF}=require('./whatsappSupportService');
const {normalizeWhatsAppPhone,configuredPhoneNumberIds}=require('../config/utils/whatsappPolicy');

const fail=(status,message)=>Object.assign(new Error(message),{status});
const senior=actor=>['super_admin','super_support_admin'].includes(actor.user_type);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const callRows="SELECT c.*,t.assigned_to,t.whatsapp_escalation_stage,t.state,t.lga FROM whatsapp_support_calls c LEFT JOIN support_tickets t ON t.id=c.ticket_id";
function canSee(actor,call){
  return Boolean(call&&STAFF.has(actor.user_type)&&(senior(actor)||(call.ticket_id&&canAccess(actor,call))));
}
function audioSdp(value){
  return typeof value==='string'&&value.length<=24000&&/^v=0\r?\n/.test(value)&&/^m=audio [1-9]\d* /m.test(value)
    &&!/^m=(video|application) [1-9]\d* /m.test(value)&&!value.includes('\0');
}

async function metaAction(row,action,answer){
  const env=process.env;
  if(!env.WHATSAPP_META_TOKEN||!configuredPhoneNumberIds(env).has(row.business_phone_id))throw fail(503,'WhatsApp calling is unavailable.');
  const body={messaging_product:'whatsapp',call_id:row.provider_call_id,action};
  if(row.messaging_account_id)body.messaging_account_id=row.messaging_account_id;
  if(answer)body.session={sdp_type:'answer',sdp:answer};
  try{
    const response=await require('../config/utils/ssrfGuard').safeFetch('https://graph.facebook.com/v27.0/'+encodeURIComponent(row.business_phone_id)+'/calls',{
      method:'POST',timeout:5000,
      headers:{Authorization:'Bearer '+env.WHATSAPP_META_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    const result=await response.json();
    if(!response.ok||result.success!==true)throw Error('Meta rejected the call action');
  }catch{throw fail(502,'WhatsApp could not connect this call.');}
}

function createCallService({query=db.query.bind(db),notify,action=metaAction,env=process.env,now=Date.now}={}){
  const cleanup=async()=>{
    await query("UPDATE whatsapp_support_calls SET status='failed',offer=NULL,claim_hash=NULL,answer_hash=NULL,updated_at=NOW() WHERE status IN ('ringing','claimed','preparing','connecting','accepting') AND ring_until<=NOW()");
    await query("DELETE FROM whatsapp_support_calls WHERE updated_at<NOW()-INTERVAL '7 days'");
  };
  async function webhook(body){
    if(body.object!=='whatsapp_business_account')return;
    const allowed=configuredPhoneNumberIds(env);
    for(const entry of Array.isArray(body.entry)?body.entry:[]){
      for(const change of Array.isArray(entry.changes)?entry.changes:[]){
        const value=change.value||{},phoneId=String(value.metadata?.phone_number_id||'');
        if(change.field!=='calls'||!allowed.has(phoneId)||!/^[0-9]{1,30}$/.test(phoneId))continue;
        const accountId=/^[0-9]{1,30}$/.test(String(entry.id))?String(entry.id):null;
        for(const event of Array.isArray(value.calls)?value.calls:[]){
          if(!/^wacid\.[A-Za-z0-9_+=./-]{1,245}$/.test(event.id||'')||event.direction==='BUSINESS_INITIATED')continue;
          if(event.event==='terminate'){
            await query("INSERT INTO whatsapp_support_calls(business_phone_id,provider_call_id,status,ring_until) VALUES($1,$2,'ended',NOW()) ON CONFLICT (business_phone_id,provider_call_id) DO UPDATE SET status='ended',offer=NULL,claim_hash=NULL,answer_hash=NULL,updated_at=NOW()",[phoneId,event.id]);
            continue;
          }
          if(event.event!=='connect'||event.session?.sdp_type!=='offer'||!audioSdp(event.session.sdp))continue;
          const started=Number(event.timestamp)*1000,remaining=55000-(now()-started);
          if(!Number.isFinite(remaining)||remaining<=0||remaining>65000)continue;
          const caller=normalizeWhatsAppPhone(event.from);
          const ticket=caller?(await query('SELECT id,assigned_to,whatsapp_business_phone_id FROM support_tickets WHERE whatsapp_phone=$1',[caller])).rows[0]:null;
          const related=ticket&&(!ticket.whatsapp_business_phone_id||ticket.whatsapp_business_phone_id===phoneId)?ticket:null;
          const result=await query("INSERT INTO whatsapp_support_calls(business_phone_id,messaging_account_id,provider_call_id,ticket_id,caller_hint,offer,status,ring_until) VALUES($1,$2,$3,$4,$5,$6,'ringing',$7) ON CONFLICT(business_phone_id,provider_call_id) DO NOTHING RETURNING id",
            [phoneId,accountId,event.id,related?.id||null,caller?'••••'+caller.slice(-4):null,event.session.sdp,new Date(now()+Math.min(remaining,55000))]);
          if(result.rows[0]&&notify){
            const recipients=(await query("SELECT id FROM users WHERE is_active=TRUE AND deleted_at IS NULL AND account_suspended_at IS NULL AND (id=$1 OR user_type IN ('super_admin','super_support_admin'))",[related?.assigned_to||null])).rows;
            await Promise.allSettled(recipients.map(({id})=>notify(id,'whatsapp_support_call','Incoming WhatsApp call','Open the WhatsApp support inbox to answer.','/admin/whatsapp-support','wa:call:'+result.rows[0].id)));
          }
        }
      }
    }
  }
  async function list(actor){
    if(!STAFF.has(actor.user_type))throw fail(403,'Support staff access required.');
    const {rows}=await query(callRows+" WHERE (c.status='ringing' AND c.ring_until>NOW()) OR (c.claimed_by=$1 AND ((c.status IN ('claimed','preparing','connecting','accepting') AND c.ring_until>NOW()) OR (c.status='answered' AND c.updated_at>NOW()-INTERVAL '8 hours'))) ORDER BY c.id DESC LIMIT 100",[actor.id]);
    return rows.filter(row=>row.status==='ringing'?canSee(actor,row):Number(row.claimed_by)===Number(actor.id)).map(row=>({
      id:String(row.id),ticket_id:row.ticket_id,caller_hint:row.caller_hint,status:row.status,expires_at:row.ring_until
    }));
  }
  const byId=async id=>(await query(callRows+' WHERE c.id=$1',[id])).rows[0];
  async function claim(actor,id){
    const row=await byId(id);
    if(!canSee(actor,row))throw fail(404,'WhatsApp call not found.');
    const token=crypto.randomBytes(24).toString('hex');
    const reserved=(await query("UPDATE whatsapp_support_calls SET status='claimed',claimed_by=$2,claim_hash=$3,updated_at=NOW() WHERE id=$1 AND status='ringing' AND ring_until>NOW() RETURNING offer",[id,actor.id,hash(token)])).rows[0];
    if(!reserved)throw fail(409,'Another agent answered, or the caller hung up.');
    return {token,offer:reserved.offer};
  }
  function assertAnswer(token,answer){
    if(!/^[a-f0-9]{48}$/.test(token||'')||!audioSdp(answer)||!/^a=candidate:/m.test(answer))throw fail(400,'The call answer is invalid.');
  }
  async function failCall(row,status){
    await query("UPDATE whatsapp_support_calls SET status='failed',offer=NULL,claim_hash=NULL,answer_hash=NULL,updated_at=NOW() WHERE id=$1 AND status=$2",[row.id,status]);
    await action(row,'terminate').catch(()=>{});
  }
  async function prepare(actor,id,token,answer){
    assertAnswer(token,answer);
    const row=(await query("UPDATE whatsapp_support_calls SET status='preparing',answer_hash=$4,updated_at=NOW() WHERE id=$1 AND claimed_by=$2 AND claim_hash=$3 AND status='claimed' AND ring_until>NOW() RETURNING *",[id,actor.id,hash(token),hash(answer)])).rows[0];
    if(!row)throw fail(409,'This call is no longer available.');
    try{
      await action(row,'pre_accept',answer);
      const ready=await query("UPDATE whatsapp_support_calls SET status='connecting',updated_at=NOW() WHERE id=$1 AND status='preparing' RETURNING id",[id]);
      if(!ready.rows.length)throw fail(409,'The caller hung up.');
    }catch(error){await failCall(row,'preparing');throw error;}
  }
  async function accept(actor,id,token,answer){
    assertAnswer(token,answer);
    const row=(await query("UPDATE whatsapp_support_calls SET status='accepting',updated_at=NOW() WHERE id=$1 AND claimed_by=$2 AND claim_hash=$3 AND answer_hash=$4 AND status='connecting' AND ring_until>NOW() RETURNING *",[id,actor.id,hash(token),hash(answer)])).rows[0];
    if(!row)throw fail(409,'This call is no longer available.');
    try {
      await action(row,'accept',answer);
      const connected=await query("UPDATE whatsapp_support_calls SET status='answered',offer=NULL,answer_hash=NULL,updated_at=NOW() WHERE id=$1 AND status='accepting' RETURNING id",[id]);
      if(!connected.rows.length)throw fail(409,'The caller hung up.');
    }catch(error){await failCall(row,'accepting');throw error;}
  }
  async function finish(actor,id,token){
    if(!/^[a-f0-9]{48}$/.test(token||''))throw fail(400,'The call identifier is invalid.');
    const digest=hash(token);
    const released=await query("UPDATE whatsapp_support_calls SET status=CASE WHEN ring_until>NOW() THEN 'ringing' ELSE 'failed' END,offer=CASE WHEN ring_until>NOW() THEN offer ELSE NULL END,claimed_by=NULL,claim_hash=NULL,updated_at=NOW() WHERE id=$1 AND claimed_by=$2 AND claim_hash=$3 AND status='claimed' RETURNING id",[id,actor.id,digest]);
    if(released.rows.length)return;
    const row=(await query("UPDATE whatsapp_support_calls SET status='ending',offer=NULL,answer_hash=NULL,updated_at=NOW() WHERE id=$1 AND claimed_by=$2 AND claim_hash=$3 AND status IN ('preparing','connecting','accepting','answered','ending') RETURNING *",[id,actor.id,digest])).rows[0];
    if(!row)return;
    await action(row,'terminate');
    await query("UPDATE whatsapp_support_calls SET status='ended',claim_hash=NULL,updated_at=NOW() WHERE id=$1 AND status='ending'",[id]);
  }
  return {webhook,list,claim,prepare,accept,finish,cleanup};
}
const service=createCallService({notify:(...args)=>require('../config/utils/notificationService').createNotification(...args)});
module.exports={...service,createCallService,canSee,audioSdp};
