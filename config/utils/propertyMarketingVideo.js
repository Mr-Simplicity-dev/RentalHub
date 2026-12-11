const crypto = require('node:crypto');
const cloudinary = require('cloudinary').v2;
const db = require('../middleware/database');
const { ACTIVE_PROPERTY_FILTER } = require('./seoPageService');
const PREFIX = 'rental_platform/properties/marketing/';
const snapshotSql="jsonb_build_object('title',p.title::text,'city',p.city::text,'area',p.area::text,'state',p.state::text,'property_type',p.property_type::text,'bedrooms',p.bedrooms::text,'bathrooms',p.bathrooms::text,'rent_amount',p.rent_amount::text,'payment_frequency',p.payment_frequency::text,'structured_features',p.structured_features)";
const sourceSnapshot=property=>Object.fromEntries(["title","city","area","state","property_type","bedrooms","bathrooms","rent_amount","payment_frequency","structured_features"].map(f=>[f,f==='structured_features'?(property[f]??null):(property[f]==null?null:String(property[f]))]));
const safeAsset = id => typeof id==='string' && /^rental_platform\/properties\/marketing\/property_\d+_[a-f0-9]{32}$/.test(id);
const configure = () => {
  const {CLOUDINARY_CLOUD_NAME:cloud_name,CLOUDINARY_API_KEY:api_key,CLOUDINARY_API_SECRET:api_secret}=process.env;
  if(!cloud_name||!api_key||!api_secret) return false;
  cloudinary.config({cloud_name,api_key,api_secret});return true;
};
const signedUrl=(asset,download=false) => {
  if(!safeAsset(asset)||!configure()) return null;
  return cloudinary.utils.private_download_url(asset,'mp4',{resource_type:'video',type:'authenticated',expires_at:Math.floor(Date.now()/1000)+600,attachment:download});
};
const uploadMarketingVideo=async ({propertyId,sourceVideoUrl,sourceProperty,requestVersion,video,query=db.query.bind(db),uploader=cloudinary.uploader}) => {
  if (!configure() || !sourceProperty || !Number.isInteger(requestVersion) || requestVersion<0 || !video || !Number.isInteger(video.bytes) || video.bytes<1 || video.bytes>8000000) return false;
  const id=PREFIX+'property_'+propertyId+'_'+crypto.randomBytes(16).toString('hex');
  const old=(await query('SELECT asset_public_id FROM property_marketing_videos WHERE property_id=$1',[propertyId])).rows[0]?.asset_public_id;
  let attached=false;
  try {
    const result=await uploader.upload(video.path,{resource_type:'video',type:'authenticated',public_id:id,overwrite:false});
    if(result.public_id!==id || result.type!=='authenticated' || !Number.isInteger(result.bytes) || result.bytes<1 || result.bytes>8000000) return false;
    const saved=await query(`INSERT INTO property_marketing_videos(property_id,source_video_url,asset_public_id,bytes,source_snapshot,source_request_version)
      SELECT p.id,p.video_url,$3,$4,$5::jsonb,$6 FROM properties p WHERE p.id=$1 AND p.video_url=$2 AND p.deleted_at IS NULL AND ${snapshotSql}=$5::jsonb AND EXISTS(SELECT 1 FROM property_tour_jobs j WHERE j.property_id=p.id AND j.request_version=$6)
      ON CONFLICT(property_id) DO UPDATE SET source_video_url=EXCLUDED.source_video_url,asset_public_id=EXCLUDED.asset_public_id,bytes=EXCLUDED.bytes,source_snapshot=EXCLUDED.source_snapshot,source_request_version=EXCLUDED.source_request_version,reviewed_by=NULL,reviewed_at=NULL,created_at=NOW()
      WHERE EXISTS (SELECT 1 FROM properties p WHERE p.id=EXCLUDED.property_id AND p.video_url=EXCLUDED.source_video_url AND p.deleted_at IS NULL AND ${snapshotSql}=EXCLUDED.source_snapshot AND EXISTS(SELECT 1 FROM property_tour_jobs j WHERE j.property_id=p.id AND j.request_version=EXCLUDED.source_request_version)) RETURNING property_id`,[propertyId,sourceVideoUrl,id,result.bytes,JSON.stringify(sourceSnapshot(sourceProperty)),requestVersion]);
    attached=saved.rows.length===1;
    if(attached && safeAsset(old) && old!==id) await uploader.destroy(old,{resource_type:'video',type:'authenticated',invalidate:true}).catch(()=>{});
    return attached;
  } finally { if(!attached) await uploader.destroy(id,{resource_type:'video',type:'authenticated',invalidate:true}).catch(()=>{}); }
};
const getPublicMarketing=async(id,query=db.query.bind(db))=>{
  const result=await query(`SELECT m.asset_public_id,m.bytes FROM property_marketing_videos m JOIN properties p ON p.id=m.property_id WHERE p.id=$1 AND ${ACTIVE_PROPERTY_FILTER} AND p.deleted_at IS NULL AND m.source_video_url=p.video_url AND m.source_snapshot=${snapshotSql} AND m.reviewed_at IS NOT NULL AND m.reviewed_by IS NOT NULL AND EXISTS (SELECT 1 FROM property_tour_jobs j WHERE j.property_id=p.id AND j.request_version=m.source_request_version AND j.status='done')`,[id]);
  const row=result.rows[0];return row&&safeAsset(row.asset_public_id)?row:null;
};
const getAdminMarketing=async(id)=>{
  const result=await db.query(`SELECT m.asset_public_id,m.bytes,m.reviewed_at,m.reviewed_by FROM property_marketing_videos m JOIN properties p ON p.id=m.property_id WHERE p.id=$1 AND p.video_url=m.source_video_url AND m.source_snapshot=${snapshotSql} AND EXISTS(SELECT 1 FROM property_tour_jobs j WHERE j.property_id=p.id AND j.request_version=m.source_request_version)`,[id]);
  const row=result.rows[0];return row?{...row,preview_url:signedUrl(row.asset_public_id)}:null;
};
module.exports={uploadMarketingVideo,getPublicMarketing,getAdminMarketing,signedUrl,safeAsset,sourceSnapshot,snapshotSql};
