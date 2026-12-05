const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {Readable}=require('node:stream');
const {createPropertyCloudStorage}=require('../config/middleware/propertyCloudStorage');

const upload=(storage,mime,bytes,req={})=>new Promise((resolve,reject)=>{
  storage._handleFile(req,{mimetype:mime,stream:Readable.from([bytes])},(error,result)=>error?reject(error):resolve(result));
});
test('property storage invokes the installed SDK directly, returns Multer metadata and removes the private temporary file',async()=>{
  let localFile,options,deleted;
  const payload=Buffer.from('synthetic-photo');
  const cloudinary={uploader:{upload:async(file,opts)=>{localFile=file;options=opts;assert.deepEqual(fs.readFileSync(file),payload);return{secure_url:'https://example.invalid/test.jpg',public_id:'test/asset',bytes:payload.length};},destroy:async(id,opts)=>{deleted={id,opts};return{result:'ok'};}}};
  const storage=createPropertyCloudStorage(cloudinary,{error(){}});
  const result=await upload(storage,'image/jpeg',payload);
  assert.equal(result.path,'https://example.invalid/test.jpg');assert.equal(result.filename,'test/asset');assert.equal(options.resource_type,'image');assert.equal(options.timeout,30000);assert.equal(fs.existsSync(localFile),false);
  await new Promise((resolve,reject)=>storage._removeFile({}, {...result,mimetype:'image/jpeg'},error=>error?reject(error):resolve()));assert.equal(deleted.id,'test/asset');
});
test('provider failure returns a safe error instead of hanging and still cleans the temporary file',async()=>{
  let localFile;
  const storage=createPropertyCloudStorage({uploader:{upload:async file=>{localFile=file;throw Object.assign(new Error('private provider info'),{http_code:503});}}},{error(){}});
  await assert.rejects(upload(storage,'video/mp4',Buffer.from('synthetic-clip')),error=>error.status===502&&error.code==='PROPERTY_MEDIA_UPLOAD_FAILED'&&!error.message.includes('private provider info'));
  assert.equal(fs.existsSync(localFile),false);
});
