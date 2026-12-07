const test=require('node:test');
const assert=require('node:assert/strict');
const {createDamageImageAnalyzer,imageMediaType}=require('../services/propertyDamageImageAnalysis');
const png=Buffer.from([137,80,78,71,13,10,26,10]);
const photo='https://res.cloudinary.com/test/image/upload/photo.png';
test('maintenance analysis calls an active model and sends the real image MIME type',async()=>{
  const calls=[];const http={get:async(url,config)=>{calls.push({url,config});return{data:png};},post:async(url,body,config)=>{calls.push({url,body,config});return{data:{content:[{type:'text',text:JSON.stringify({damage_type:'crack',severity:'moderate',depth_level:'surface',description:'A visible crack.',repair_recommendation:'Arrange inspection.',urgency:'medium',estimated_width_cm:25})}]}};}};
  const analyze=createDamageImageAnalyzer({http,env:{ANTHROPIC_API_KEY:'test-key'},log:{error(){}}});
  const result=await analyze([photo]);assert.equal(result.damage_type,'crack');assert.equal(result.estimated_width_cm,null);assert.equal(calls[1].body.model,'claude-sonnet-5-5');assert.equal(calls[1].body.messages[0].content[0].source.media_type,'image/png');assert.equal(calls[1].config.timeout,35000);
});
test('unconfigured, rejected or invalid images never fabricate an assessment or expose secrets',async()=>{
  const create=(env,http)=>createDamageImageAnalyzer({env,http,log:{error(){}}});
  assert.equal((await create({},{})([photo])).code,'VISION_NOT_CONFIGURED');
  assert.equal((await create({ANTHROPIC_API_KEY:'test'},{get:async()=>{throw Error('must not fetch');}})(['http://localhost/private'])).code,'INVALID_PHOTO_SOURCE');
  const result=await create({ANTHROPIC_API_KEY:'test'},{get:async()=>({data:png}),post:async()=>{throw Object.assign(Error('private provider info'),{response:{status:400,data:{error:{type:'invalid_request_error'}}}});}})([photo]);assert.equal(result.code,'VISION_REQUEST_FAILED');assert.ok(!JSON.stringify(result).includes('private provider info'));
  assert.equal(imageMediaType(Buffer.from([255,216,255,224])),'image/jpeg');assert.equal(imageMediaType(Buffer.from('not an image')),null);
});
