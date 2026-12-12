const fs=require('node:fs');const path=require('node:path');
const ROOT='/sys/fs/cgroup';
const SERVICES=[
  ['call_relay','Call relay','system.slice/coturn.service'],
  ['video_worker','Dedicated property video worker','system.slice/rentalhub-video.service'],
  ['api','API and shared PM2 services','system.slice/pm2-root.service'],
  ['web','Web server','system.slice/nginx.service'],
  ['database','PostgreSQL','system.slice/system-postgresql.slice/postgresql@16-main.service'],
  ['cache','Redis','system.slice/redis-server.service']
];
function readUdpBuffers(read=fs.readFileSync){
 try{
  const [header,data]=read('/proc/net/snmp','utf8').split('\n').filter(line=>line.startsWith('Udp: '));
  const names=header.trim().split(/\s+/),values=data.trim().split(/\s+/);
  const receive=number(values[names.indexOf('RcvbufErrors')]),send=number(values[names.indexOf('SndbufErrors')]);
  return receive==null||send==null?null:{receive_drops_since_boot:receive,send_drops_since_boot:send};
 }catch{return null;}
}
const number=value=>/^\d+$/.test(String(value||'').trim())?Number(value):null;
function createResourceReader({read=fs.readFileSync,now=Date.now}={}){
  const previous=new Map();
  return ()=>{
    const timestamp=now(),result=[];
    for(const [key,label,group] of SERVICES){
      const file=name=>{try{return read(path.join(ROOT,group,name),'utf8').trim();}catch{return null;}};
      const current=number(file('memory.current')),high=number(file('memory.high')),max=number(file('memory.max')),weight=number(file('cpu.weight'));
      const stat=file('cpu.stat'),usage=number(stat?.match(/^usage_usec\s+(\d+)$/m)?.[1]);
      if(current===null&&usage===null){result.push({key,label,available:false});previous.delete(key);continue;}
      const prior=previous.get(key),cpu=prior&&timestamp>prior.time&&usage!=null&&usage>=prior.usage?Math.round((usage-prior.usage)/(timestamp-prior.time)/10)/100:null;
      if(usage!=null)previous.set(key,{usage,time:timestamp});
      const [quota,period]=(file('cpu.max')||'').split(/\s+/);
      const memEvents=file('memory.events')||'';
      result.push({key,label,available:true,memory_mb:current==null?null:Math.round(current/1048576),memory_high_mb:high==null?null:Math.round(high/1048576),memory_max_mb:max==null?null:Math.round(max/1048576),cpu_weight:weight,cpu_cores_used:cpu,cpu_core_limit:number(quota)&&number(period)?Number(quota)/Number(period):null,oom_kills:number(memEvents.match(/^oom_kill\s+(\d+)$/m)?.[1])});
    }
    let worker=null;try{const value=JSON.parse(read('/run/rentalhub-video/heartbeat.json','utf8'));const time=Date.parse(value.updatedAt);if(Number.isFinite(time)&&['starting','checking_or_processing','waiting','degraded','stopping','stopped'].includes(value.status))worker={status:timestamp-time<=45000?value.status:'stale',updated_at:value.updatedAt,last_sweep:value.lastSweep||null,last_result:value.lastResult?{processed:Number(value.lastResult.processed)||0,succeeded:Number(value.lastResult.succeeded)||0,errors:Number(value.lastResult.errors)||0,skipped:Boolean(value.lastResult.skipped)}:null};}catch{}
    return {services:result,worker,udp_buffers:readUdpBuffers(read)};
  };
}
const readServiceResources=createResourceReader();
module.exports={createResourceReader,readServiceResources,readUdpBuffers};
