const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const quality=require('../../client/src/utils/callQualityController.cjs');
const {localRelayCapacity}=require('../../config/utils/callRelayCapacity');
const {recordSample,getQualitySummary,prune,canStartTourWithCalls,sanitizeSample,createPressureGate}=require('../../services/callCapacityService');
test('adaptive quality uses hysteresis and recommends audio only on severe connection without ending calls',()=>{
 const q=quality.createQualityState();assert.equal(q.current().label,'480p');
 const poor={bandwidth:100000,lossPercent:18,rttMs:1000};assert.equal(q.sample(poor).poor,false);
 const reduced=q.sample(poor);assert.equal(reduced.profile.label,'360p');assert.equal(reduced.poor,true);
 const good={bandwidth:3000000,lossPercent:0,rttMs:30};q.sample(good);q.sample(good);assert.equal(q.sample(good).profile.label,'480p');q.sample(good);q.sample(good);assert.equal(q.sample(good).profile.label,'720p');
 assert.equal(fs.readFileSync(path.resolve(__dirname,'../../RentalHubMobile/src/utils/callQualityController.cjs'),'utf8'),fs.readFileSync(path.resolve(__dirname,'../../client/src/utils/callQualityController.cjs'),'utf8'));
});
test('quality monitor scopes camera and screen caps, samples traffic without content, and stops',async()=>{
 let now=40000,mode='camera',bandwidth=100000,bytes=10000,cleared=0;const params=[],samples=[],labels=[];
 const camera={enabled:true,getSettings:()=>({width:720,height:1280})},screen={enabled:true,getSettings:()=>({width:1920,height:1080})};
 const sender={track:camera,getParameters:()=>({encodings:[{}]}),setParameters:async p=>params.push(p.encodings[0])};
 const peer={connectionState:'connected',getSenders:()=>[sender],getStats:async()=>new Map([['pair',{id:'pair',type:'candidate-pair',nominated:true,state:'succeeded',localCandidateId:'local',availableOutgoingBitrate:bandwidth,currentRoundTripTime:.6}],['local',{id:'local',type:'local-candidate',candidateType:'relay'}],['remote',{id:'remote',type:'remote-inbound-rtp',fractionLost:.18,jitter:.012}],['out',{id:'out',type:'outbound-rtp',bytesSent:bytes}]])};
 const monitor=quality.startCallQualityMonitor({peer,getCameraTrack:()=>camera,getScreenTrack:()=>screen,getMode:()=>mode,onQuality:x=>labels.push(x),onSample:x=>samples.push(x),now:()=>now,timers:{setInterval:()=>1,clearInterval:()=>cleared++}});
 await monitor.tick();now+=5000;bytes+=5000;await monitor.tick();assert.equal(params.at(-1).maxBitrate,300000);assert.equal(params.at(-1).scaleResolutionDownBy,2);assert.equal(labels.at(-1).poor,true);
 mode='screen';sender.track=screen;now+=30000;await monitor.tick();assert.equal(params.at(-1).scaleResolutionDownBy,1);assert.equal(params.at(-1).maxFramerate,8);assert.equal(samples.at(-1).mode,'screen');assert.equal(samples.at(-1).relay,true);
 monitor.stop();await monitor.tick();assert.equal(cleared,1);assert.equal(camera.enabled,true);
});
test('local relay pressure reads only numeric limits and unique occupied ports',()=>{
 const hex=(49160).toString(16),other=(49161).toString(16);const config='min-port=49160\nmax-port=49260\ntotal-quota=100\nbps-capacity=20971520\nstatic-auth-secret=do-not-return';
 const read=file=>file.includes('turnserver')?config:'sl local_address rem_address\n0: 00000000:'+hex+' 00000000:0000\n1: 00000000:'+other+' 00000000:0000\n';
 const result=localRelayCapacity(read);assert.equal(result.capacity,100);assert.equal(result.occupiedPorts,2);assert.equal(result.bandwidthLimitBytesPerSecond,20971520);assert.doesNotMatch(JSON.stringify(result),/secret/);
});
test('call-aware admission defers video when relay is pressured or many active samples exist',async()=>{
 const deps={baseGuard:()=>true,relay:()=>({utilization:.1,bandwidthLimitBytesPerSecond:20000000}),query:async()=>({rows:[{active:5,relay_rate:100000}]})};
 assert.equal(await canStartTourWithCalls({},deps),true);assert.equal(await canStartTourWithCalls({}, {...deps,relay:()=>({utilization:.3})}),false);
 assert.equal(await canStartTourWithCalls({}, {...deps,query:async()=>({rows:[{active:30,relay_rate:0}]})}),false);
 assert.equal(await canStartTourWithCalls({}, {...deps,baseGuard:()=>false}),false);
});
test('telemetry migration and accepted call ownership, throttle, aggregates and expiry',async()=>{
 const pg=new PGlite();const q=(sql,args=[])=>pg.query(sql,args);const call='00000000-0000-0000-0000-000000000001';
 try{await pg.exec("CREATE TABLE users(id int PRIMARY KEY);INSERT INTO users VALUES(1),(2),(3);CREATE TABLE call_sessions(id uuid PRIMARY KEY,caller_id int,receiver_id int,status text,updated_at timestamptz DEFAULT NOW());INSERT INTO call_sessions(id,caller_id,receiver_id,status) VALUES('"+call+"',1,2,'accepted');");
 const migration=fs.readFileSync(path.resolve(__dirname,'../../migrations/2077_call_capacity_samples.sql'),'utf8');await pg.exec(migration);await pg.exec(migration);
 const sample={mode:'screen',relay:true,bitrate:300000,lossPercent:2,jitterMs:15,rttMs:200,participant:'ignore',audio:'ignore'};
 assert.equal(sanitizeSample(null),null);assert.equal(sanitizeSample({...sample,bitrate:100000000}).bitrate,null);
 assert.equal(await recordSample(call,3,sample,q),false);assert.equal(await recordSample(call,1,sample,q),true);assert.equal(await recordSample(call,1,sample,q),false);
 const result=await getQualitySummary(q);assert.equal(result.sampled_endpoints,1);assert.equal(result.screen_sharing_calls,1);assert.equal(Number(result.sampled_relay_outgoing_bps),300000);assert.equal(result.avg_loss_percent,2);
 await q("UPDATE call_sessions SET status='ended'");assert.equal((await getQualitySummary(q)).sampled_endpoints,0);assert.equal(await recordSample(call,2,sample,q),false);
 await q("UPDATE call_capacity_samples SET updated_at=NOW()-INTERVAL '2 days'");await prune(q);assert.equal(Number((await q('SELECT COUNT(*) FROM call_capacity_samples')).rows[0].count),0);
 }finally{await pg.close();}
});

test('240p is available under sustained severe pressure and remote-side relay is counted',()=>{
 const state=quality.createQualityState(),poor={bandwidth:90000,lossPercent:20};
 for(let i=0;i<4;i++)state.sample(poor);
 assert.equal(state.current().label,'240p');
 const sample=quality.readStats([{id:'pair',type:'candidate-pair',selected:true,localCandidateId:'a',remoteCandidateId:'b'},{id:'a',candidateType:'host'},{id:'b',candidateType:'relay'}]);
 assert.equal(sample.relay,true);
 assert.equal(quality.readStats([{id:'pair',type:'candidate-pair',selected:true}]).relay,null);
});
test('poor relayed calls hold video starts and allow recovery after quiet period',async()=>{
 let time=1,loss=6;const pressureGate=createPressureGate({now:()=>time,quietMs:60000});
 const deps={baseGuard:()=>true,relay:()=>({utilization:.1}),pressureGate,query:async()=>({rows:[{active:8,relay_loss:loss}]})};
 assert.equal(await canStartTourWithCalls({},deps),false);
 loss=0;time+=30000;assert.equal(await canStartTourWithCalls({},deps),false);
 time+=30001;assert.equal(await canStartTourWithCalls({},deps),true);
});
