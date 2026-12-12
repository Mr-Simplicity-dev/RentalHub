require('dotenv').config();
if(process.env.PROPERTY_TOUR_EXTERNAL_WORKERS!=='true')throw Error('Set PROPERTY_TOUR_EXTERNAL_WORKERS=true on the API and worker before running a separate worker.');
const maxPool=Number(process.env.PROPERTY_TOUR_WORKER_DB_POOL_MAX);
if(Number.isInteger(maxPool)&&maxPool>=1&&maxPool<=10)process.env.DB_POOL_MAX=String(maxPool);
const fs=require('node:fs');
const {runPropertyTourJobs}=require('../jobs/propertyTourJobs');
const {canStartTourWithCalls:canStartTour,createPressureGate}=require('../services/callCapacityService');
const pressureGate=createPressureGate();
const {stopActiveTourEncoders}=require('../config/utils/propertyTourVideo');
const db=require('../config/middleware/database');
const concurrency=Math.max(1,Math.min(2,Number(process.env.PROPERTY_TOUR_WORKER_CONCURRENCY)||Number(process.env.PROPERTY_TOUR_CONCURRENCY)||1));
const heartbeat=process.env.PROPERTY_TOUR_WORKER_HEARTBEAT;
let stopping=false,sleepTimer=null,wake=null,state={status:'starting',lastSweep:null,lastResult:null};
function publish(patch={}){state={...state,...patch};if(!heartbeat)return;try{const temp=heartbeat+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify({...state,updatedAt:new Date().toISOString()}),{mode:0o644});fs.renameSync(temp,heartbeat);}catch{}}
const pulse=setInterval(()=>publish(),15000);pulse.unref?.();
const stop=()=>{stopping=true;publish({status:'stopping'});stopActiveTourEncoders();if(sleepTimer)clearTimeout(sleepTimer);wake?.();};
process.once('SIGTERM',stop);process.once('SIGINT',stop);
(async()=>{publish();while(!stopping){publish({status:'checking_or_processing'});const result=await runPropertyTourJobs({canStart:async options=>!stopping&&await canStartTour(options,{pressureGate}),concurrency});publish({status:result.errors?'degraded':'waiting',lastSweep:new Date().toISOString(),lastResult:{processed:result.processed||0,succeeded:result.succeeded||0,skipped:Boolean(result.skipped),reason:result.reason||null,errors:result.errors||0}});if(!stopping)await new Promise(resolve=>{wake=resolve;sleepTimer=setTimeout(resolve,30000);});sleepTimer=null;wake=null;}publish({status:'stopped'});clearInterval(pulse);if(typeof db.close==='function')await db.close();process.exit(0);})().catch(error=>{publish({status:'degraded'});console.error(error.code||'VIDEO_WORKER_FAILED');process.exit(1);});
