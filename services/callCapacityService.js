const db=require('../config/middleware/database');
const {localRelayCapacity}=require('../config/utils/callRelayCapacity');
const num=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?Math.round(v*100)/100:null;
function sanitizeSample(sample={}){
  if(!sample||typeof sample!=='object'||!['camera','screen','off','hold'].includes(sample.mode))return null;
  return {mode:sample.mode,relay:typeof sample.relay==='boolean'?sample.relay:null,bitrate:num(sample.bitrate,8000000),loss:num(sample.lossPercent,100),jitter:num(sample.jitterMs,10000),rtt:num(sample.rttMs,10000)};
}
async function recordSample(callId,userId,payload,query=db.query.bind(db)){
  const sample=sanitizeSample(payload);if(!sample||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callId||'')||!Number.isSafeInteger(Number(userId))||Number(userId)<1)return false;
  const r=await query(`INSERT INTO call_capacity_samples(call_id,user_id,media_mode,relay,outgoing_bitrate,loss_percent,jitter_ms,rtt_ms)
    SELECT id,$2,$3,$4,$5,$6,$7,$8 FROM call_sessions WHERE id=$1 AND status='accepted' AND (caller_id=$2 OR receiver_id=$2)
    ON CONFLICT(call_id,user_id) DO UPDATE SET media_mode=EXCLUDED.media_mode,relay=EXCLUDED.relay,outgoing_bitrate=EXCLUDED.outgoing_bitrate,loss_percent=EXCLUDED.loss_percent,jitter_ms=EXCLUDED.jitter_ms,rtt_ms=EXCLUDED.rtt_ms,updated_at=NOW()
    WHERE call_capacity_samples.updated_at < NOW()-INTERVAL '25 seconds' RETURNING call_id`,[callId,userId,sample.mode,sample.relay,sample.bitrate==null?null:Math.round(sample.bitrate),sample.loss,sample.jitter,sample.rtt]);return r.rows.length===1;
}
async function getQualitySummary(query=db.query.bind(db)){
  const result=await query(`SELECT COUNT(*)::int AS sampled_endpoints,COUNT(DISTINCT s.call_id) FILTER(WHERE media_mode='screen')::int AS screen_sharing_calls,
    COUNT(*) FILTER(WHERE relay IS TRUE)::int AS relay_endpoints,COUNT(*) FILTER(WHERE relay IS FALSE)::int AS direct_endpoints,
    COALESCE(SUM(outgoing_bitrate) FILTER(WHERE relay IS TRUE),0)::bigint AS sampled_relay_outgoing_bps,
    AVG(loss_percent)::float AS avg_loss_percent,AVG(jitter_ms)::float AS avg_jitter_ms,AVG(rtt_ms)::float AS avg_rtt_ms
    FROM call_capacity_samples s JOIN call_sessions c ON c.id=s.call_id WHERE c.status='accepted' AND s.updated_at>NOW()-INTERVAL '90 seconds'`);
  const failures=await query("SELECT COUNT(*)::int AS failed FROM call_sessions WHERE status='failed' AND updated_at>NOW()-INTERVAL '24 hours'");
  return {...result.rows[0],failed_24h:failures.rows[0]?.failed||0};
}
async function prune(query=db.query.bind(db)){await query(`DELETE FROM call_capacity_samples WHERE (call_id,user_id) IN (SELECT call_id,user_id FROM call_capacity_samples WHERE updated_at<NOW()-INTERVAL '1 day' LIMIT 5000)`);}
const isCallPressure=({relay,active=0,relayRate=0,loss=0}={})=>Boolean(relay&&relay.utilization>=0.30)||Number(active)>=30||Number(active)>=8&&Number(loss)>=5||Boolean(relay?.bandwidthLimitBytesPerSecond&&Number(relayRate)>=relay.bandwidthLimitBytesPerSecond*8*.35);
function createPressureGate({now=Date.now,quietMs=60000}={}){
 let waitUntil=0;
 return {hold(){waitUntil=now()+quietMs;return false;},ready(){return now()>=waitUntil;}};
}
async function canStartTourWithCalls(options={},dependencies={}){
  if(!(dependencies.baseGuard||require('../config/utils/propertyTourCapacityGuard').canStartTour)(options))return false;
  const relay=(dependencies.relay||localRelayCapacity)();if(isCallPressure({relay}))return dependencies.pressureGate?.hold()??false;
  try{const query=dependencies.query||db.query.bind(db);const result=await query(`SELECT COUNT(*) FILTER(WHERE relay IS TRUE)::int AS active,AVG(loss_percent) FILTER(WHERE relay IS TRUE)::float AS relay_loss,COALESCE(SUM(outgoing_bitrate) FILTER(WHERE relay IS TRUE),0)::bigint AS relay_rate FROM call_capacity_samples s JOIN call_sessions c ON c.id=s.call_id WHERE c.status='accepted' AND s.updated_at>NOW()-INTERVAL '90 seconds'`);
    const row=result.rows[0];if(isCallPressure({relay,active:row?.active,relayRate:row?.relay_rate,loss:row?.relay_loss}))return dependencies.pressureGate?.hold()??false;
  }catch{} return dependencies.pressureGate?.ready()??true;
}
module.exports={recordSample,sanitizeSample,getQualitySummary,prune,canStartTourWithCalls,isCallPressure,createPressureGate};
