const axios = require('../config/utils/ssrfGuard');
const logger = require('../config/utils/logger');

const DEFAULT_MODEL = 'claude-sonnet-5-5';
const MAX_IMAGE_BYTES = 3500000;
const unavailable = code => ({ error: 'AI analysis unavailable', code });

function imageMediaType(bytes) {
  if (bytes.subarray(0,3).equals(Buffer.from([255,216,255]))) return 'image/jpeg';
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6))) return 'image/gif';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'image/webp';
  return null;
}

const prompt = `Assess only visible property maintenance damage in this photograph. Do not guess hidden damage, a precise measurement without a known scale, or structural safety. If evidence is unclear, say so and recommend an appropriate human inspection. Return only a JSON object with these fields:
{"damage_type":"scratch/crack/hole/dent/stain/water_damage/mold/other","severity":"minor/moderate/severe","estimated_width_cm":null,"estimated_height_cm":null,"depth_level":"surface/shallow/deep/structural or null","description":"one or two factual sentences","repair_recommendation":"practical next step, recommend a qualified professional if a safety concern is visible","urgency":"low/medium/high"}.`;

function normalizeAnalysis(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const pick=(name,allowed)=>allowed.includes(value[name])?value[name]:null;
  const text=(name,max)=>typeof value[name]==='string'?value[name].trim().slice(0,max):'';
  const result={damage_type:pick('damage_type',['scratch','crack','hole','dent','stain','water_damage','mold','other']),severity:pick('severity',['minor','moderate','severe']),depth_level:pick('depth_level',['surface','shallow','deep','structural']),urgency:pick('urgency',['low','medium','high']),estimated_width_cm:null,estimated_height_cm:null,description:text('description',1500),repair_recommendation:text('repair_recommendation',1500)};
  return result.damage_type && result.severity && result.description && result.repair_recommendation && result.urgency ? result : null;
}

function createDamageImageAnalyzer({http=axios,env=process.env,log=logger}={}) {
  return async function analyzeDamagePhotoUrls(photoUrls=[]) {
    if (!photoUrls.length) return null;
    if (!env.ANTHROPIC_API_KEY) return unavailable('VISION_NOT_CONFIGURED');
    try {
      const url=new URL(photoUrls[0]);
      if(url.protocol!=='https:' || url.hostname!=='res.cloudinary.com') return unavailable('INVALID_PHOTO_SOURCE');
      const photo=await http.get(url.href,{responseType:'arraybuffer',timeout:10000,maxContentLength:MAX_IMAGE_BYTES,maxRedirects:0});
      const bytes=Buffer.from(photo.data);
      const mediaType=imageMediaType(bytes);
      if(!mediaType||bytes.length>MAX_IMAGE_BYTES) return unavailable('UNSUPPORTED_PHOTO');
      const result=await http.post('https://api.anthropic.com/v1/messages',{
        model:env.PROPERTY_DAMAGE_AI_MODEL||DEFAULT_MODEL,
        max_tokens:1024,
        messages:[{role:'user',content:[{type:'image',source:{type:'base64',media_type:mediaType,data:bytes.toString('base64')}},{type:'text',text:prompt}]}]
      },{timeout:35000,maxContentLength:100000,headers:{'x-api-key':env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','Content-Type':'application/json'}});
      const raw=(result.data?.content||[]).filter(part=>part.type==='text').map(part=>part.text).join('\n');
      const analysis=normalizeAnalysis(JSON.parse(raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,'').trim()));
      if(!analysis)return unavailable('VISION_INCOMPLETE');
      return analysis;
    }catch(error){
      log.error('AI damage analysis failed',{status:error.response?.status||null,code:error.response?.data?.error?.type||error.code||'VISION_ERROR'});
      return unavailable('VISION_REQUEST_FAILED');
    }
  };
}

module.exports={createDamageImageAnalyzer,imageMediaType,normalizeAnalysis,analyzeDamagePhotoUrls:createDamageImageAnalyzer()};
