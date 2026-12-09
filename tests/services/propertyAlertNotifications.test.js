const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function loadService({stateName='Lagos',recipients=[]}={}){
 const calls=[],notifications=[],module={exports:{}};
 const db={query:async(sql,args=[])=>{
  calls.push({sql,args});
  if(sql.startsWith('SELECT state_name FROM states'))return{rows:stateName?[{state_name:stateName}]:[]};
  if(sql.includes('SELECT u.id,u.user_type FROM users u'))return{rows:recipients};
  throw Error('Unexpected query: '+sql);
 }};
 const dependencies={
  './logger':{error(){}},
  '../middleware/database':db,
  './mailer':{sendEmail:async()=>{}},
  '../../services/propertyAlertDeliveryService':{enqueue:async()=>{}},
  './notificationService':{createNotification:async(...args)=>{notifications.push(args);}},
  './stateName':{normalizeStateName:value=>String(value||'').trim().toLowerCase()==='fct'?'federal capital territory':String(value||'').trim().toLowerCase()},
  './locationDirectory':{normalizeLgaKey:value=>String(value||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-')},
 };
 vm.runInNewContext(fs.readFileSync(require.resolve('../../config/utils/propertyAlertService'),'utf8'),{
  module,exports:module.exports,require:name=>dependencies[name]||(()=>{throw Error('Unexpected dependency: '+name);})(),process,console,
 });
 return{service:module.exports,calls,notifications};
}

test('Homepage property requests notify both super roles and matching state/LGA support',async()=>{
 const recipients=[
  {id:1,user_type:'super_admin'},
  {id:2,user_type:'super_support_admin'},
  {id:3,user_type:'state_support_admin'},
  {id:4,user_type:'lga_support_admin'},
 ];
 const f=loadService({recipients});
 await f.service.notifyTenantPropertyRequestAdmins({id:42,state_id:5,lga_name:'Ikeja'});
 assert.deepEqual([...f.calls[1].args],['lagos','ikeja']);
 assert.deepEqual(f.notifications.map(row=>row[0]),[1,2,3,4]);
 assert.ok(f.notifications.every(row=>row[1]==='tenant_property_request'&&row[5]==='tenant-property-request:42'));
});

test('Property requests without a state notify the global queue only',async()=>{
 const f=loadService({stateName:null,recipients:[{id:1,user_type:'super_admin'},{id:2,user_type:'super_support_admin'}]});
 await f.service.notifyTenantPropertyRequestAdmins({id:43,state_id:null,lga_name:null});
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.notifications.map(row=>row[0]),[1,2]);
});
