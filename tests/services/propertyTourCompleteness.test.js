const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { PGlite } = require('@electric-sql/pglite');
const { verifyCompleteTour, OUTPUT_WIDTH, OUTPUT_HEIGHT } = require('../../config/utils/propertyTourVideo');
const { canStartTour } = require('../../config/utils/propertyTourCapacityGuard');

test('final video verification rejects shortened, wrong-resolution, or missing requested audio', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tour-verification-'));
  const file = path.join(folder, 'test.mp4');
  fs.writeFileSync(file, 'synthetic probe fixture');
  const probe = (duration, audio=true, width=OUTPUT_WIDTH) => () => ({
    status: 0, stdout: JSON.stringify({ format: {duration:String(duration)}, streams: [
      {codec_type:'video',width,height:OUTPUT_HEIGHT}, ...(audio ? [{codec_type:'audio'}] : [])
    ]})
  });
  try {
    assert.equal(verifyCompleteTour(file,40,true,probe(40)),true);
    assert.equal(verifyCompleteTour(file,40,true,probe(30)),false);
    assert.equal(verifyCompleteTour(file,40,true,probe(40,false)),false);
    assert.equal(verifyCompleteTour(file,40,true,probe(40,true,720)),false);
  } finally { fs.unlinkSync(file); fs.rmdirSync(folder); }
});

test('video queue pauses before starting work when memory or CPU headroom is insufficient', () => {
  const gb = 1024 ** 3;
  assert.equal(canStartTour({diskBytes:100*gb,availableBytes:9*gb,load:2,cpuCount:6}),true);
  assert.equal(canStartTour({diskBytes:100*gb,availableBytes:4*gb,load:2,cpuCount:6}),false);
  assert.equal(canStartTour({diskBytes:100*gb,availableBytes:9*gb,load:5,cpuCount:6}),false);
});

test('real PostgreSQL queue waits for all declared clips, then claims exactly once; legacy pending jobs wait for grace period', async () => {
  const storage = new PGlite();
  const db = {query:(sql,params=[]) => storage.query(sql,params)};
  const processed = [];
  const mod={exports:{}};
  const source=fs.readFileSync(require.resolve('../../jobs/propertyTourJobs'),'utf8');
  vm.runInNewContext(source,{module:mod,exports:mod.exports,process:{env:{}},require:name=>{
    if(name.includes('backgroundJobRuntime'))return{timeout:()=>{},interval:()=>{}};
    if(name.includes('database'))return db;
    if(name.includes('logger'))return{warn(){},error(e){throw Error(String(e))}};
    if(name.includes('propertyTourService'))return{generatePropertyTour:async({propertyId})=>{processed.push(propertyId);return true;}};
    throw Error(name);
  }});
  try {
    await storage.exec('CREATE TABLE properties(id integer PRIMARY KEY,deleted_at timestamptz,video_url text); CREATE TABLE property_clips(property_id integer);');
    const sql=fs.readFileSync(path.join(__dirname,'../../migrations/2072_property_tour_media_completion.sql'),'utf8');
    await storage.exec(sql);
    await storage.query('INSERT INTO properties(id,tour_expected_clip_count) VALUES (1,2),(2,0),(3,NULL)');
    await storage.query('INSERT INTO property_clips(property_id) VALUES (1)');
    await mod.exports.ensureTourJobSchema();
    await storage.query("INSERT INTO property_tour_jobs(property_id) VALUES (1),(2),(3)");
    await mod.exports.runPropertyTourJobs();
    assert.deepEqual(processed,[2]);
    assert.equal((await storage.query('SELECT status FROM property_tour_jobs WHERE property_id=1')).rows[0].status,'pending');
    await storage.query('INSERT INTO property_clips(property_id) VALUES (1)');
    await storage.query("UPDATE property_tour_jobs SET updated_at=NOW()-INTERVAL '3 minutes' WHERE property_id=3");
    await mod.exports.runPropertyTourJobs();
    assert.deepEqual(processed.slice(1).sort((a,b)=>a-b),[1,3]);
    await mod.exports.runPropertyTourJobs();
    assert.equal(processed.length,3);
  } finally {await storage.close()}
});

test('concurrent anonymous property reads share only the current flag query; subsequent reads see changed maintenance state', async () => {
  const file=path.resolve(__dirname,'../../config/middleware/featureFlags.js');
  const realRequire=require('node:module').createRequire(file);
  let reads=0, maintenance=false;
  const mod={exports:{}};
  const query=async sql=>{
    if(sql.startsWith('SELECT key, enabled')) {
      reads++;
      const snapshot=maintenance;
      await new Promise(resolve=>setTimeout(resolve,5));
      return {rows:[{key:'maintenance_mode',enabled:snapshot}]};
    }
    return {rows:[]};
  };
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{
    module:mod,exports:mod.exports,process:{env:{}},
    require:name=>name==='./database'?{query}:name==='../utils/logger'?{error(){}}:realRequire(name)
  });
  const get=mod.exports.getFeatureFlagsMap;
  const first=await Promise.all(Array.from({length:20},()=>get({coalesce:true})));
  assert.equal(reads,1);
  assert.ok(first.every(flags=>flags.maintenance_mode===false));
  maintenance=true;
  assert.equal((await get({coalesce:true})).maintenance_mode,true);
  assert.equal(reads,2);
  await get();
  assert.equal(reads,3);
});

test('anonymous property candidate cache isolates filters, refreshes invalid pages and never caches authenticated requests', async () => {
  const { createPublicPropertyPageCache } = require('../../config/utils/publicPropertyPageCache');
  let calls=0, time=0;
  const cache=createPublicPropertyPageCache({ttlMs:1000,maxEntries:2,now:()=>time});
  const q=(params,anonymous=true,refresh=false)=>cache.get({sql:'property IDs',params,anonymous,refresh,load:async()=>[++calls]});
  assert.deepEqual(await Promise.all([q([1]),q([1]),q([1])]),[[1],[1],[1]]);
  assert.deepEqual(await q([2]),[2]);
  assert.deepEqual(await q([1],false),[3]);
  assert.deepEqual(await q([1],true,true),[4]);
  time=1001;
  assert.deepEqual(await q([1]),[5]);
});

test('capacity reservation keeps enough memory and CPU for a second video', () => {
  const gb=1024**3;
  assert.equal(canStartTour({diskBytes:100*gb,availableBytes:9*gb,load:2,cpuCount:6,reservedJobs:1}),true);
  assert.equal(canStartTour({diskBytes:100*gb,availableBytes:6*gb,load:2,cpuCount:6,reservedJobs:1}),false);
  assert.equal(canStartTour({diskBytes:100*gb,availableBytes:9*gb,load:3,cpuCount:6,reservedJobs:1}),false);
});

test('video admission pauses when scratch storage falls below reserve',()=>{const gb=1024**3;assert.equal(canStartTour({diskBytes:9*gb,availableBytes:10*gb,load:0,cpuCount:6}),false);assert.equal(canStartTour({diskBytes:11*gb,availableBytes:10*gb,load:0,cpuCount:6,reservedJobs:1}),false);});
