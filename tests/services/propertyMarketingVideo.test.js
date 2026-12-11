const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const service=require('../../config/utils/propertyMarketingVideo'), db=require('../../config/middleware/database');
const express=require('express');
test('marketing derivative is private, capped, reviewed, current and checked on each share request',async()=>{
 const pg=new PGlite(), original=db.query, originalMock=db.isMockActive, originalConnect=db.connect, keys=['CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET'], saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));let server;
 const query=(sql,args=[])=>pg.query(sql,args);const uploads=[],removed=[];
 const uploader={upload:async(_path,options)=>{uploads.push(options);return{public_id:options.public_id,type:options.type,bytes:7000000}},destroy:async(id)=>{removed.push(id);return{result:'ok'}}};
 try{
  await pg.exec("CREATE TABLE users(id int PRIMARY KEY,assigned_state text,assigned_city text); INSERT INTO users VALUES (3,NULL,NULL),(4,'Abuja',NULL); CREATE TABLE states(id int PRIMARY KEY,state_name text); INSERT INTO states VALUES(1,'Lagos'); CREATE TABLE properties(id int PRIMARY KEY,state_id int,title text,city text,area text,state text,property_type text,bedrooms int,bathrooms int,rent_amount numeric(12,2),payment_frequency text,structured_features jsonb,video_url text,is_verified bool,is_available bool,deleted_at timestamptz,expires_at timestamptz,ownership_verification_status text,created_at timestamptz DEFAULT NOW(),updated_at timestamptz DEFAULT NOW());CREATE TABLE property_tour_jobs(property_id int,status text,request_version int); INSERT INTO property_tour_jobs VALUES(1,'done',0);CREATE TABLE feature_flags(key text,enabled bool,ownership_gate_enabled_at timestamptz);CREATE TABLE property_photos(id int,property_id int,photo_url text,is_primary bool,upload_order int); INSERT INTO properties(id,state_id,title,city,area,state,property_type,bedrooms,bathrooms,rent_amount,payment_frequency,structured_features,video_url,is_verified,is_available) VALUES(1,1,'Private phone 08012345678','Sensitive city','Secret road','Lagos','apartment',2,2,1200000,'yearly','{}','https://example.test/protected-master.mp4',true,true); INSERT INTO property_photos VALUES(1,1,'https://res.cloudinary.com/test/image/upload/preview.jpg',true,0)");
  const migration=fs.readFileSync(path.resolve(__dirname,'../../migrations/2073_property_marketing_video.sql'),'utf8');
  await pg.exec(migration);await pg.exec(migration);
  process.env.CLOUDINARY_CLOUD_NAME='test-only-cloud';process.env.CLOUDINARY_API_KEY='12345';process.env.CLOUDINARY_API_SECRET='dummy-test-only';
  const property=(await query('SELECT * FROM properties WHERE id=1')).rows[0];
  const produce=()=>service.uploadMarketingVideo({propertyId:1,sourceVideoUrl:property.video_url,sourceProperty:property,requestVersion:0,video:{path:'synthetic.mp4',bytes:7000000},query,uploader});
  assert.equal(await produce(),true);assert.equal(uploads[0].type,'authenticated');assert.equal(uploads[0].overwrite,false);
  assert.equal(await service.getPublicMarketing(1,query),null,'unreviewed video cannot be shared');
  db.query=async (sql,args=[])=>{if(sql.includes('CREATE TABLE IF NOT EXISTS property_operations')){await pg.exec(sql);return{rows:[]};}return query(sql,args)};
  db.connect=async()=>({query,release(){}});db.isMockActive=()=>false;
  const review=require('../../services/adminService').reviewPropertyMarketingVideo;
  const verifyDecision=async(user,asset,approved)=>{const res={statusCode:200,status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};await review({params:{id:'1'},user,body:{asset_public_id:asset,approved}},res);return res;};
  const asset=(await query('SELECT asset_public_id FROM property_marketing_videos')).rows[0].asset_public_id;
  assert.equal((await verifyDecision({id:4,user_type:'state_admin'},asset,true)).statusCode,409);
  assert.equal((await verifyDecision({id:3,user_type:'super_admin'},asset.replace(/.$/,'f')===asset?asset.replace(/.$/,'e'):asset.replace(/.$/,'f'),true)).statusCode,409);
  assert.equal((await verifyDecision({id:3,user_type:'super_admin'},asset,true)).statusCode,200);
  assert.equal((await query('SELECT COUNT(*)::int AS count FROM property_operations')).rows[0].count,1);
  const ready=await service.getPublicMarketing(1,query);assert.equal(ready.bytes,7000000);
  const signed=new URL(service.signedUrl(ready.asset_public_id));assert.equal(signed.protocol,'https:');assert.equal(signed.hostname,'api.cloudinary.com');assert.equal(signed.searchParams.get('type'),'authenticated');assert.ok(Number(signed.searchParams.get('expires_at'))>Date.now()/1000);
  // Use the real preview router through HTTP and the isolated PostgreSQL fixture.
  db.query=query;db.isMockActive=()=>false;const app=express();app.use(require('../../routes/publicPropertySeoRoutes'));app.use('/api/properties',require('../../routes/properties'));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const url='http://127.0.0.1:'+server.address().port+'/properties/1?share=video';
  let response=await fetch(url,{headers:{'user-agent':'WhatsApp'}}),html=await response.text();assert.equal(response.status,200);assert.match(html,/<video controls/);assert.match(html,/marketing-video/);assert.match(html,/View listing and apply/);assert.doesNotMatch(html,/08012345678|Secret road|Sensitive city|protected-master|property_1_[a-f0-9]{32}|dummy-test-only/);
  const base='http://127.0.0.1:'+server.address().port;response=await fetch(base+'/api/properties/1/share');assert.equal(response.status,200);assert.match(await response.text(),/<video controls/);response=await fetch(base+'/api/properties/1/marketing-video',{redirect:'manual'});assert.equal(response.status,302);assert.equal(new URL(response.headers.get('location')).hostname,'api.cloudinary.com');
  await query("UPDATE property_tour_jobs SET status='processing'");assert.equal(await service.getPublicMarketing(1,query),null);await query("UPDATE property_tour_jobs SET status='done',request_version=1");assert.equal(await service.getPublicMarketing(1,query),null);await query('UPDATE property_tour_jobs SET request_version=0');
  await query('UPDATE properties SET rent_amount=1400000');assert.equal(await service.getPublicMarketing(1,query),null);
  await query('UPDATE properties SET rent_amount=1200000,is_available=false');assert.equal(await service.getPublicMarketing(1,query),null);response=await fetch(url);assert.equal(response.status,404);response=await fetch(base+'/api/properties/1/marketing-video',{redirect:'manual'});assert.equal(response.status,404);
  await query("UPDATE properties SET is_available=true,deleted_at=NOW()");assert.equal(await service.getPublicMarketing(1,query),null);
  await query('UPDATE properties SET deleted_at=NULL,is_verified=false');assert.equal(await service.getPublicMarketing(1,query),null);
  await query('UPDATE properties SET is_verified=true');assert.equal(await produce(),true);assert.ok(removed.includes(ready.asset_public_id));assert.equal(await service.getPublicMarketing(1,query),null,'replacement must be reviewed again');
  await query("UPDATE property_marketing_videos SET reviewed_at=NOW(),reviewed_by=3");await query("UPDATE properties SET video_url='https://example.test/replacement.mp4'");assert.equal(await service.getPublicMarketing(1,query),null);
  const count=(await query('SELECT COUNT(*)::int AS count FROM property_marketing_videos')).rows[0].count;assert.equal(count,1);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));db.query=original;db.isMockActive=originalMock;db.connect=originalConnect;for(const k of keys)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];await pg.close();}
});
test('share links on web and mobile route to the public preview, not protected media',()=>{
 for(const f of ['client/src/components/properties/PropertyShareButton.jsx','RentalHubMobile/src/screens/home/PropertyDetailScreen.js'])assert.match(fs.readFileSync(path.resolve(__dirname,'../..',f),'utf8'),/share=video/);
 assert.match(fs.readFileSync(path.resolve(__dirname,'../../routes/admin.js'),'utf8'),/marketing-review.*requireAdminOrSuperAdmin/);
});
