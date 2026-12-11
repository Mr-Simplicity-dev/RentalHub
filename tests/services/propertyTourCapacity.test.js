const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {
  supportsTourEncoding,
  selectTourEncoder,
  boundTourFfmpegArgs,
  getTourThreadLimit,
  clipLabelWindows,
  buildClipArgs,
} = require('../../config/utils/propertyTourVideo');
const { createPublicPropertyCountCache } = require('../../config/utils/publicPropertyCountCache');
const { isRoutinePublicRead } = require('../../config/middleware/auditMiddleware');

test('tour encoder must support text, transitions and H.264 before selection', () => {
  const probe = (binary, args) => ({
    status: 0,
    stdout: args.includes('-filters') ?
      (binary === 'working' ? 'drawtext drawbox overlay scale crop zoompan xfade' : 'drawbox overlay scale crop zoompan xfade') :
      'libx264',
  });
  assert.equal(supportsTourEncoding('broken', probe), false);
  assert.equal(supportsTourEncoding('working', probe), true);
  assert.equal(selectTourEncoder(['broken', 'working'], name => supportsTourEncoding(name, probe)), 'working');
  assert.equal(selectTourEncoder(['broken'], name => supportsTourEncoding(name, probe)), null);
});

test('encoder thread bounds preserve resolution and apply output and filter limits', () => {
  assert.equal(getTourThreadLimit('99'), 4);
  assert.equal(getTourThreadLimit('invalid'), 2);
  const args = boundTourFfmpegArgs(['-i','source.jpg','-c:v','libx264','-s','3840x2160','out.mp4'], 2);
  assert.ok(args.includes('3840x2160'));
  assert.deepEqual(args.slice(0, 5), ['-nostdin','-filter_threads','2','-filter_complex_threads','2']);
  assert.equal(args[args.indexOf('-c:v') - 2], '-threads');
  assert.equal(args[args.indexOf('-c:v') - 1], '2');
});

test('captured clip labels follow the clip reel crossfade timing', () => {
  const windows = clipLabelWindows(['Kitchen', '', 'Bedroom'], 3);
  assert.equal(windows.length, 2);
  assert.deepEqual(windows[0], { label: 'Kitchen', from: 0, to: 3.3 });
  assert.deepEqual(windows[1], { label: 'Bedroom', from: 7.3, to: 10.6 });
});

test('clip reel carries the captured room label into ffmpeg', () => {
  const args = buildClipArgs({
    outputPath: 'out.mp4',
    clipPaths: ['kitchen.mp4', 'bedroom.mp4'],
    clipLabels: ['Kitchen', 'Bedroom'],
  });
  const filters = args[args.indexOf('-filter_complex') + 1];
  assert.match(filters, /text='Kitchen'/);
  assert.match(filters, /text='Bedroom'/);
  assert.match(filters, /deshake=rx=32:ry=32/);
  assert.match(filters, /setpts=2\.0000\*PTS/);
});

test('public count cache coalesces concurrent loads, isolates filters and expires; private requests always read directly', async () => {
  let calls=0, time=0;
  const cache = createPublicPropertyCountCache({ ttlMs: 1000, maxEntries: 2, now:()=>time });
  const load = async () => ({ rows: [{ count: String(++calls) }] });
  const q = (params, anonymous=true) => cache.get({sql:'SELECT COUNT(*) WHERE state=$1',params,anonymous,load});
  const results=await Promise.all([q([1]),q([1]),q([1])]);
  assert.equal(calls,1);
  assert.equal(results[0].rows[0].count,'1');
  assert.equal((await q([2])).rows[0].count,'2');
  assert.equal((await q([1],false)).rows[0].count,'3');
  time=1001;
  assert.equal((await q([1])).rows[0].count,'4');
  const broken=()=>cache.get({sql:'bad',params:[],anonymous:true,load:()=>Promise.reject(Error('failed'))});
  await assert.rejects(broken(),/failed/);
  await assert.rejects(broken(),/failed/);
});

test('routine access split is opt in, only successful anonymous public read URLs qualify', () => {
  const enabled={PUBLIC_READ_ACCESS_LOG_ENABLED:'true'};
  const req={method:'GET',originalUrl:'/api/properties/search?search=private',headers:{}};
  assert.equal(isRoutinePublicRead(req,{statusCode:200},'API Request','system',enabled),true);
  assert.equal(isRoutinePublicRead(req,{statusCode:200},'API Request','system',{}),false);
  for(const bad of [{...req,user:{id:2}},{...req,headers:{authorization:'token'}},{...req,headers:{cookie:'session'}},{...req,method:'POST'},{...req,originalUrl:'/api/admin/properties'}]){
    assert.equal(isRoutinePublicRead(bad,{statusCode:200},'API Request','system',enabled),false);
  }
  assert.equal(isRoutinePublicRead(req,{statusCode:403},'API Request','system',enabled),false);
  assert.equal(isRoutinePublicRead(req,{statusCode:200},'financial.review','system',enabled),false);
});

const runTourJobCase = async ({ videoUrl = null, forceRefresh = false, forceAgain = false } = {}) => {
  const calls = [];
  let generated = null;
  const jobs = [{
    id: 1,
    property_id: 10,
    attempts: 1,
    force_refresh: forceRefresh,
    request_version: forceRefresh ? 1 : 0,
  }];
  const db = {
    query: async (sql, params = []) => {
      calls.push({ sql, params });
      if (sql.includes('FOR UPDATE SKIP LOCKED')) {
        return { rows: jobs.length ? [jobs.shift()] : [] };
      }
      if (sql.startsWith('SELECT video_url')) return { rows: [{ video_url: videoUrl }] };
      if (sql.startsWith('SELECT force_refresh')) {
        return {
          rows: [{
            force_refresh: forceAgain,
            request_version: forceAgain && forceRefresh ? 2 : forceRefresh ? 1 : 0,
          }],
        };
      }
      return { rows: [] };
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../../jobs/propertyTourJobs'), 'utf8'), {
    module,
    exports: module.exports,
    process: { env: {} },
    require: (name) => {
      if (name.includes('backgroundJobRuntime')) return { timeout: () => {}, interval: () => {} };
      if (name.includes('database')) return db;
      if (name.includes('logger')) return { warn() {}, error() {} };
      if (name.includes('propertyTourService')) {
        return {
          generatePropertyTour: async (options) => {
            generated = options;
            return true;
          },
        };
      }
      throw Error(name);
    },
  });
  const result = await module.exports.runPropertyTourJobs();
  return { calls, generated, result };
};

test('a forced tour refresh regenerates only tours this platform generated', async () => {
  const generatedTour = await runTourJobCase({
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/property_tour_123.mp4',
    forceRefresh: true,
  });
  assert.equal(generatedTour.generated.force, true);
  assert.equal(generatedTour.result.succeeded, 1);

  const landlordVideo = await runTourJobCase({
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/property_vid_123.mp4',
    forceRefresh: true,
  });
  assert.equal(landlordVideo.generated, null);
  assert.equal(landlordVideo.result.succeeded, 1);
});

test('a clip arriving during a render leaves the tour job pending for another pass', async () => {
  const outcome = await runTourJobCase({
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/property_tour_123.mp4',
    forceRefresh: true,
    forceAgain: true,
  });
  assert.equal(outcome.result.succeeded, 1);
  assert.ok(outcome.calls.some(({ sql }) =>
    sql.includes("SET status = 'pending'") && sql.includes('attempts = 0')
  ));
});

test('tour queue prevents overlapping sweeps and claims one distinct pending job per render', async () => {
  const source=fs.readFileSync(require.resolve('../../jobs/propertyTourJobs'),'utf8');
  let release, rendered=0, firstStarted;
  const started=new Promise(resolve=>{firstStarted=resolve});
  const jobs=[{id:1,property_id:10,attempts:1},{id:2,property_id:20,attempts:1}];
  const claims=[];
  const db={query:async(sql,params=[])=>{
    if(sql.includes('FOR UPDATE SKIP LOCKED')){
      claims.push(params);
      const found=jobs.find(job=>!params[2].includes(job.id));
      return {rows:found?[found]:[]};
    }
    if(sql.startsWith('SELECT video_url'))return{rows:[{video_url:params[0]===20?'existing-video':null}]};
    return {rows:[]};
  }};
  const module={exports:{}};
  vm.runInNewContext(source,{module,exports:module.exports,process:{env:{}},require:name=>{
    if(name.includes('backgroundJobRuntime'))return{timeout:()=>{},interval:()=>{}};
    if(name.includes('database'))return db;
    if(name.includes('logger'))return{warn(){},error(){}};
    if(name.includes('propertyTourService'))return{generatePropertyTour:async()=>{rendered++;firstStarted();await new Promise(resolve=>{release=resolve});return true;}};
    throw Error(name);
  }});
  const first=module.exports.runPropertyTourJobs();
  await started;
  assert.equal((await module.exports.runPropertyTourJobs()).skipped,true);
  release();
  const result=await first;
  assert.equal(result.processed,2);
  assert.equal(result.succeeded,2);
  assert.equal(rendered,1);
  assert.ok(claims.every(params=>params[1]===1));
});