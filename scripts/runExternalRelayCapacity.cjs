'use strict';
const dgram=require('node:dgram'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {execFile}=require('node:child_process');
const COOKIE=0x2112a442;
const TYPE={allocate:3,refresh:4,permission:8,send:0x16,data:0x17};
const ATTR={user:6,integrity:8,error:9,lifetime:13,peer:18,data:19,realm:20,nonce:21,relay:22,transport:25};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitUntil(target){
 for(let remaining=target-performance.now();remaining>0;remaining=target-performance.now()){
  if(remaining>4)await sleep(Math.max(1,remaining-4));
  else await new Promise(resolve=>setImmediate(resolve));
 }
}
function attr(type,data){const b=Buffer.alloc(4+Math.ceil(data.length/4)*4);b.writeUInt16BE(type);b.writeUInt16BE(data.length,2);data.copy(b,4);return b;}
function packet(type,id,list,key){const body=Buffer.concat(list),h=Buffer.alloc(20);h.writeUInt16BE(type);h.writeUInt16BE(body.length+(key?24:0),2);h.writeUInt32BE(COOKIE,4);id.copy(h,8);const before=Buffer.concat([h,body]);return key?Buffer.concat([before,attr(ATTR.integrity,crypto.createHmac('sha1',key).update(before).digest())]):before;}
function parse(b){if(b.length<20||b.readUInt32BE(4)!==COOKIE||b.readUInt16BE(2)+20>b.length)return null;const attrs=new Map();for(let i=20;i+4<=b.length;){const n=b.readUInt16BE(i+2);if(i+4+n>b.length)return null;attrs.set(b.readUInt16BE(i),b.subarray(i+4,i+4+n));i+=4+Math.ceil(n/4)*4;}return{type:b.readUInt16BE(),id:b.subarray(8,20).toString('hex'),attrs};}
function address(ip,port){const b=Buffer.alloc(8);b[1]=1;b.writeUInt16BE(port^(COOKIE>>>16),2);Buffer.from(ip.split('.').map(Number)).copy(b,4);b.writeUInt32BE((b.readUInt32BE(4)^COOKIE)>>>0,4);return b;}
class Endpoint{
 constructor(options,kind){this.options=options;this.kind=kind;this.socket=dgram.createSocket('udp4');this.waiting=new Map();this.seen=new Set();this.sent=0;this.errors=0;this.socket.on('message',b=>{const p=parse(b);if(!p)return;if(p.type===TYPE.data){const data=p.attrs.get(ATTR.data);if(data?.length>=4)this.seen.add(data.readUInt32BE());}else this.waiting.get(p.id)?.(p);});this.socket.on('error',()=>{this.errors++;});}
 async connect(){await new Promise((resolve,reject)=>{this.socket.once('error',reject);this.socket.connect(this.options.port,this.options.host,()=>{this.socket.removeListener('error',reject);resolve();});});}
 async request(type,attrs=[],auth=false){const id=crypto.randomBytes(12),hex=id.toString('hex'),wire=packet(type,id,auth?[attr(ATTR.user,Buffer.from(this.options.user)),attr(ATTR.realm,this.realm),attr(ATTR.nonce,this.nonce),...attrs]:attrs,auth?this.key:null);for(const timeout of [800,1600]){const response=await new Promise(resolve=>{const t=setTimeout(()=>{this.waiting.delete(hex);resolve(null);},timeout);this.waiting.set(hex,p=>{clearTimeout(t);this.waiting.delete(hex);resolve(p);});this.socket.send(wire,err=>{if(err)this.errors++;});});if(response)return response;}throw Error('TURN request timeout');}
 async allocate(){await this.connect();const attrs=[attr(ATTR.transport,Buffer.from([17,0,0,0]))];const challenge=await this.request(TYPE.allocate,attrs);this.realm=challenge.attrs.get(ATTR.realm);this.nonce=challenge.attrs.get(ATTR.nonce);if(!this.realm||!this.nonce)throw Error('No TURN challenge');this.key=crypto.createHash('md5').update(this.options.user+':'+this.realm.toString()+':'+this.options.password).digest();const p=await this.request(TYPE.allocate,attrs,true);this.relay=p.attrs.get(ATTR.relay);if(this.relay?.length!==8)throw Error('TURN allocation rejected');}
 async permission(peer){const ipv4=peer.readUInt32BE(4)^COOKIE;const ip=[ipv4>>>24,(ipv4>>>16)&255,(ipv4>>>8)&255,ipv4&255].join('.');if(ip!==this.options.relayIp)throw Error('Unexpected peer IP');this.peer=peer;const p=await this.request(TYPE.permission,[attr(ATTR.peer,peer)],true);if(p.type!==0x108)throw Error('TURN peer permission rejected');}
 send(n){const data=Buffer.alloc(this.kind==='voice'?160:1200);data.writeUInt32BE(n);const wire=packet(TYPE.send,crypto.randomBytes(12),[attr(ATTR.peer,this.peer),attr(ATTR.data,data)]);this.sent++;this.socket.send(wire,err=>{if(err)this.errors++;});}
 async close(){if(this.relay)try{await this.request(TYPE.refresh,[attr(ATTR.lifetime,Buffer.alloc(4))],true);}catch{}try{this.socket.close();}catch{}}
}
const STAGES=[[10,5],[20,10],[50,20],[100,50],[200,100],[500,250]];
async function runStage(options,stage){
 const [voice,video]=STAGES[stage-1];const endpoints=[],ready=[];
 for(const [kind,count] of [['voice',voice],['video',video]])for(let i=0;i<count;i++){
   const make=id=>new Endpoint({...options,user:options.user+':'+id,password:crypto.createHmac('sha1',options.secret).update(options.user+':'+id).digest('base64')},kind);
   const id=endpoints.length,a=make(id),b=make(id+1);endpoints.push(a,b);ready.push({a,b});
 }
 try{
  let next=0;
  await Promise.all(Array.from({length:Math.min(24,ready.length)},async()=>{while(next<ready.length){const {a,b}=ready[next++];try{await Promise.allSettled([a.allocate(),b.allocate()]);if(a.relay&&b.relay){const results=await Promise.allSettled([a.permission(b.relay),b.permission(a.relay)]);if(results.every(r=>r.status==='fulfilled')){a.ready=true;b.ready=true;}}}catch{}}}));
  const search=options.startSearch?.();
  const active=endpoints.filter(e=>e.ready),start=performance.now();let peakLate=0,missedTicks=0;
  const pump=async(kind,interval)=>{const group=active.filter(e=>e.kind===kind);for(let n=0;n<Math.floor(14000/interval);n++){const target=start+n*interval;await waitUntil(target);const late=performance.now()-target;peakLate=Math.max(peakLate,late);if(late>interval*1.5){missedTicks++;continue;}for(const e of group)e.send(n);}};
  await Promise.all([pump('voice',20),pump('video',10)]);await sleep(1200);
  const summary=kind=>{const all=endpoints.filter(e=>e.kind===kind),sent=all.reduce((n,e)=>n+e.sent,0),received=all.reduce((n,e)=>n+e.seen.size,0);return{requested:all.length/2,connected:all.filter(e=>e.ready).length/2,sent,received,lossPercent:sent?Math.max(0,(sent-received)*100/sent):null,clientErrors:all.reduce((n,e)=>n+e.errors,0)};};
  return {stage,voice:summary('voice'),video:summary('video'),clientPeakLateMs:Math.round(peakLate),clientMissedTicks:missedTicks,search:search?await search:null};
 }finally{for(let i=0;i<endpoints.length;i+=48)await Promise.all(endpoints.slice(i,i+48).map(e=>e.close()));}
}
if(require.main===module){const stage=Number(process.argv[2]),host=process.env.RELAY_TEST_HOST,relayIp=process.env.RELAY_TEST_PEER,secret=process.env.RELAY_TEST_SECRET,port=Number(process.env.RELAY_TEST_PORT||13478);
 if(!STAGES[stage-1]||!host||!relayIp||!secret||port!==13478)throw Error('Use the isolated TURN test listener on UDP 13478');
 const key=process.env.RELAY_TEST_SSH_KEY;
 const startSearch=key?()=>new Promise(resolve=>{
   const command="set -e; cd /var/lib/rentalhub-capacity-test/app; systemctl is-active rentalhub-external-test-render; grep '^Udp:' /proc/net/snmp; node scripts/runCapacityReadTest.js http://127.0.0.1:5501 900 25; grep '^Udp:' /proc/net/snmp; curl -fsS -o /dev/null https://rentalhub.com.ng/api/health";
   execFile('ssh',['-i',key,'-o','IdentitiesOnly=yes','-o','BatchMode=yes','root@'+host,command],{timeout:45000},(error,stdout)=>{const match=stdout.match(/\{[\s\S]*\}/);let result=null;try{result=JSON.parse(match?.[0]);}catch{}resolve({ok:!error&&result?.errors===0,renderActive:stdout.startsWith('active'),stats:result,udp:stdout.split(/\r?\n/).filter(line=>/^Udp:/.test(line))});});
 }):null;
 runStage({host,relayIp,secret,port,startSearch,user:String(Math.floor(Date.now()/1000)+300)+':capacity'},stage).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.message);process.exitCode=1;});}
module.exports={STAGES,address,attr,packet,parse,runStage};
