const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createResourceReader}=require('../../config/utils/serviceResourceMetrics');
const {localRelayCapacity}=require('../../config/utils/callRelayCapacity');
test('service resources measure actual cgroup values, use two samples for CPU and report unavailable service',()=>{
 let now=100000,usage=1000000,heartbeat='waiting';
 const read=file=>{const p=file.replace(/\\/g,'/');if(p==='/run/rentalhub-video/heartbeat.json')return JSON.stringify({status:heartbeat,updatedAt:new Date(now).toISOString(),lastResult:{processed:1,succeeded:1,errors:0}});if(!p.includes('rentalhub-video.service'))throw Error('unavailable');const key=p.split('/').at(-1);return {'memory.current':'104857600','memory.high':'2621440000','memory.max':'3670016000','cpu.weight':'25','cpu.stat':'usage_usec '+usage+'\n','cpu.max':'200000 100000','memory.events':'oom_kill 0\n'}[key]??'';};
 const get=createResourceReader({read,now:()=>now});let result=get(),worker=result.services.find(s=>s.key==='video_worker');assert.equal(worker.memory_mb,100);assert.equal(worker.memory_max_mb,3500);assert.equal(worker.cpu_core_limit,2);assert.equal(worker.cpu_cores_used,null);assert.equal(result.worker.status,'waiting');assert.equal(result.services.find(s=>s.key==='call_relay').available,false);
 now+=5000;usage+=7500000;result=get();assert.equal(result.services.find(s=>s.key==='video_worker').cpu_cores_used,1.5);
});
test('worker relay fallback reads only numeric limits when private config is inaccessible',()=>{
 const read=file=>{if(file.endsWith('turnserver.conf'))throw Error('permission denied');if(file.endsWith('relay-capacity.conf'))return 'min-port=49160\nmax-port=49260\ntotal-quota=100\nbps-capacity=20971520';return 'sl local_address rem_address\n0: 00000000:'+Number(49160).toString(16)+' 00000000:0000';};
 assert.equal(localRelayCapacity(read).capacity,100);assert.equal(localRelayCapacity(read).occupiedPorts,1);
});
test('deployment worker is restricted, capped and not a second embedded scheduler',()=>{
 const root=path.resolve(__dirname,'../..'),unit=fs.readFileSync(path.join(root,'deploy/rentalhub-video.service'),'utf8'),worker=fs.readFileSync(path.join(root,'scripts/runPropertyTourWorker.js'),'utf8'),jobs=fs.readFileSync(path.join(root,'jobs/propertyTourJobs.js'),'utf8');
 for(const pattern of [/DynamicUser=yes/,/CPUQuota=200%/,/CPUWeight=25/,/MemoryHigh=2500M/,/MemoryMax=3500M/,/ProtectSystem=strict/,/PrivateTmp=yes/,/PROPERTY_TOUR_WORKER_CONCURRENCY=1/])assert.match(unit,pattern);
 assert.match(jobs,/PROPERTY_TOUR_EXTERNAL_WORKERS === 'true'/);assert.match(worker,/PROPERTY_TOUR_WORKER_DB_POOL_MAX/);assert.match(worker,/heartbeat/);assert.match(worker,/stopActiveTourEncoders/);
});

test('network diagnostics report only numeric UDP buffer counters and tolerate missing metrics',()=>{
 const {readUdpBuffers}=require('../../config/utils/serviceResourceMetrics');
 const result=readUdpBuffers(()=> 'Udp: InDatagrams RcvbufErrors SndbufErrors\nUdp: 700 3 2\n');
 assert.deepEqual(result,{receive_drops_since_boot:3,send_drops_since_boot:2});
 assert.equal(readUdpBuffers(()=> 'unavailable'),null);
});
