const PROFILES=Object.freeze([
  {label:'240p',width:426,height:240,bitrate:140000,fps:10},
  {label:'360p',width:640,height:360,bitrate:300000,fps:15},
  {label:'480p',width:854,height:480,bitrate:650000,fps:24},
  {label:'720p',width:1280,height:720,bitrate:1300000,fps:30}
]);
const finite=v=>v!=null&&Number.isFinite(Number(v))?Number(v):null;
const clamp=(v,min,max)=>v==null?null:Math.max(min,Math.min(max,v));
function readStats(report){
 const rows=Array.isArray(report)?report:typeof report?.values==='function'?[...report.values()]:Object.values(report||{});
 const index=new Map(rows.map(row=>[row.id,row]));
 const transport=rows.find(r=>r.type==='transport'&&r.selectedCandidatePairId),pair=index.get(transport?.selectedCandidatePairId)||rows.find(r=>r.type==='candidate-pair'&&(r.selected||r.nominated&&r.state==='succeeded'));
 const localType=index.get(pair?.localCandidateId)?.candidateType, remoteType=index.get(pair?.remoteCandidateId)?.candidateType;
 const remote=rows.filter(r=>r.type==='remote-inbound-rtp');
 const losses=remote.map(r=>finite(r.fractionLost)).filter(v=>v!=null);
 const jitters=remote.map(r=>finite(r.jitter)).filter(v=>v!=null);
 const outbound=rows.filter(r=>r.type==='outbound-rtp'&&!r.isRemote);
 return {bandwidth:clamp(finite(pair?.availableOutgoingBitrate),0,100000000),rttMs:clamp((finite(pair?.currentRoundTripTime)??finite(remote[0]?.roundTripTime))==null?null:(finite(pair?.currentRoundTripTime)??finite(remote[0]?.roundTripTime))*1000,0,10000),lossPercent:losses.length?clamp(Math.max(...losses)*100,0,100):null,jitterMs:jitters.length?clamp(Math.max(...jitters)*1000,0,10000):null,relay:localType==='relay'||remoteType==='relay'?true:localType&&remoteType?false:null,bytesSent:outbound.length?outbound.reduce((sum,r)=>sum+(finite(r.bytesSent)||0),0):null};
}
function createQualityState(){
 let tier=2,bad=0,good=0,severe=0;
 return {sample(stats){
 const low=stats.bandwidth!=null&&stats.bandwidth<550000||stats.lossPercent!=null&&stats.lossPercent>5||stats.rttMs!=null&&stats.rttMs>450;
 const veryLow=stats.bandwidth!=null&&stats.bandwidth<200000||stats.lossPercent!=null&&stats.lossPercent>15||stats.rttMs!=null&&stats.rttMs>900;
 const high=stats.bandwidth!=null&&stats.bandwidth>1800000&&(stats.lossPercent==null||stats.lossPercent<2)&&(stats.rttMs==null||stats.rttMs<220);
 bad=low?bad+1:0;good=high?good+1:0;severe=veryLow?severe+1:0;
 if(bad>=2){tier=Math.max(veryLow?0:Math.min(tier,1),tier-1);bad=0;good=0;}else if(good>=3){tier=Math.min(PROFILES.length-1,tier+1);good=0;}
 return {profile:PROFILES[tier],poor:severe>=2};},current:()=>PROFILES[tier]};
}
async function preferAudio(peer){
 const sender=peer.getSenders?.().find(s=>s.track?.kind==='audio');
 if(!sender)return null;
 try{
   const params=sender.getParameters?.();
   if(params?.encodings?.length&&typeof sender.setParameters==='function'){
     params.encodings=params.encodings.map(e=>({...e,priority:'high',networkPriority:'high'}));
     await sender.setParameters(params);
   }
 }catch{}
 return sender.track;
}
async function applyProfile(sender,track,profile){
 if(!sender||!track||sender.track!==track||track.enabled===false)return false;
 try{const params=sender.getParameters?.();if(params?.encodings?.length&&typeof sender.setParameters==='function'){
 const settings=track.getSettings?.()||{};const shortSide=Math.min(Number(settings.width)||1280,Number(settings.height)||720);
 params.encodings=params.encodings.map(encoding=>({...encoding,maxBitrate:profile.bitrate,maxFramerate:profile.fps,scaleResolutionDownBy:profile.screen?1:Math.max(1,shortSide/profile.height)}));
 await sender.setParameters(params);return true;
 }}catch{}
 try{if(track.applyConstraints&&!profile.screen){await track.applyConstraints({width:{ideal:profile.width},height:{ideal:profile.height},frameRate:{ideal:profile.fps,max:profile.fps}});return true;}}catch{}
 return false;
}
function startCallQualityMonitor({peer,getCameraTrack,getScreenTrack,getMode,onQuality=()=>{},onSample=()=>{},intervalMs=5000,now=Date.now,timers={setInterval,clearInterval}}){
 const state=createQualityState();let stopped=false,busy=false,lastTrack=null,lastProfile=null,lastSample=0,previous=null,lastAudioTrack=null;
 async function tick(){
 if(stopped||busy||!peer||!['connected','completed'].includes(peer.connectionState)&&!['connected','completed'].includes(peer.iceConnectionState))return;
 busy=true;
 try{
 const stats=readStats(await peer.getStats());if(stopped)return;
 const mode=getMode?.()||'off',track=mode==='screen'?getScreenTrack?.():getCameraTrack?.();const result=state.sample(stats);
 const screenTiers={ '240p':[250000,5], '360p':[400000,8], '480p':[750000,12], '720p':[1200000,15] };
 const [screenBitrate,screenFps]=screenTiers[result.profile.label];
 const profile=mode==='screen'?{label:'screen-'+result.profile.label,bitrate:screenBitrate,fps:screenFps,screen:true}:result.profile;
 const audio=peer.getSenders?.().find(sender=>sender.track?.kind==='audio')?.track;
 if(audio&&audio!==lastAudioTrack)lastAudioTrack=await preferAudio(peer);
 if(stopped)return;
 if(['camera','screen'].includes(mode)&&track){const sender=peer.getSenders?.().find(s=>s.track===track);if(sender&&(lastTrack!==track||lastProfile!==profile.label)){if(await applyProfile(sender,track,profile)){lastTrack=track;lastProfile=profile.label;}}}
 if(stopped)return;
 const timestamp=now();let bitrate=null;if(previous&&stats.bytesSent!=null&&previous.bytesSent!=null&&timestamp>previous.time&&stats.bytesSent>=previous.bytesSent)bitrate=clamp(Math.round((stats.bytesSent-previous.bytesSent)*8000/(timestamp-previous.time)),0,100000000);
 previous={time:timestamp,bytesSent:stats.bytesSent};
 onQuality({label:['camera','screen'].includes(mode)&&lastTrack===track?lastProfile:null,poor:result.poor});
 if(timestamp-lastSample>=30000){lastSample=timestamp;onSample({mode,lossPercent:stats.lossPercent,jitterMs:stats.jitterMs,rttMs:stats.rttMs,relay:stats.relay,bitrate});}
 }catch{}finally{busy=false;}
 }
 const timer=timers.setInterval(tick,intervalMs);timer?.unref?.();
 return {tick,stop(){stopped=true;timers.clearInterval(timer);}};
}
module.exports={PROFILES,readStats,createQualityState,applyProfile,startCallQualityMonitor};
