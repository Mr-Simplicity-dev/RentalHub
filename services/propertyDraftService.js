const db = require('../config/middleware/database');
const { getPropertyManagerContext } = require('../config/utils/agentSystem');

const validKey = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{16,80}$/.test(value);
const maxMedia = 13;
const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']);
const snapshotFields = ['title','description','state','state_id','lga_name','city','area','full_address','latitude','longitude','property_type','bedrooms','bathrooms','parking_spaces','rent_amount','payment_frequency','amenities','is_available'];
const invalid = message => Object.assign(new Error(message), { status: 400 });
const mimeMatches = (mime, bytes) => Buffer.isBuffer(bytes) && (mime==='image/jpeg' ? bytes.subarray(0,3).equals(Buffer.from([255,216,255])) : mime==='image/png' ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : mime==='image/webp' ? bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP' : mime==='video/webm' ? bytes.subarray(0,4).equals(Buffer.from([26,69,223,163])) : bytes.toString('ascii',4,8)==='ftyp');

function normalizeDraft(payload) {
  if (!payload || !validKey(payload.submissionKey) || !payload.form || typeof payload.form !== 'object') throw invalid('Invalid property draft.');
  const form = {};
  for (const key of snapshotFields) {
    const value = payload.form[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') form[key] = value;
  }
  const media = Array.isArray(payload.media) ? payload.media : [];
  if (media.length > maxMedia || new Set(media.map(item => item?.id)).size !== media.length) throw invalid('Too many or repeated draft media files.');
  const cleanMedia = media.map(item => {
    if (!item || !validKey(item.id) || !['photo','clip','video'].includes(item.kind) || !allowedMime.has(item.mimeType)) throw invalid('Invalid draft media.');
    if (item.kind === 'photo' ? !item.mimeType.startsWith('image/') : !item.mimeType.startsWith('video/')) throw invalid('Invalid media type.');
    if (item.kind !== 'video' && (typeof item.token !== 'string' || !/^[a-f0-9]{48}$/.test(item.token))) throw invalid('Invalid live capture token.');
    return { id: item.id, kind: item.kind, mimeType: item.mimeType, name: String(item.name || 'capture').slice(0,120), token: item.kind === 'video' ? null : item.token, expiresAt: Number(item.expiresAt) || 0, staged: item.staged === true };
  });
  if (cleanMedia.filter(i => i.kind === 'photo').length > 8 || cleanMedia.filter(i => i.kind === 'clip').length > 4 || cleanMedia.filter(i => i.kind === 'video').length > 1) throw invalid('Too many draft photos or clips.');
  const result = { form, submissionKey: payload.submissionKey, structuredFeatures: payload.structuredFeatures && typeof payload.structuredFeatures === 'object' ? payload.structuredFeatures : {}, media: cleanMedia, submissionAttempted: payload.submissionAttempted === true, createdPropertyId: Number.isSafeInteger(payload.createdPropertyId) && payload.createdPropertyId > 0 ? payload.createdPropertyId : null };
  if (Buffer.byteLength(JSON.stringify(result)) > 100000) throw invalid('Draft is too large.');
  return result;
}

async function scope(req) {
  const context = await getPropertyManagerContext({ user: req.user, requiredPermission: 'can_manage_properties' });
  if (!context.authorized) throw Object.assign(new Error('You cannot manage property drafts.'), { status: 403 });
  return [req.user.id, context.landlordUserId];
}
function handler(fn) {
  return async (req,res) => {
    try {
      res.set('Cache-Control','no-store');
      await fn(req,res,await scope(req));
    } catch (error) {
      if (!error.status) req.logger?.error('Property draft failed', { code: error.code });
      if (!res.headersSent) res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Could not save or load the draft.' });
    }
  };
}

const get = handler(async (req,res,ids) => {
  const { rows } = await db.query(`SELECT d.submission_key,d.revision,d.payload,p.id AS created_property_id FROM property_listing_drafts d
    LEFT JOIN properties p ON p.landlord_id=d.landlord_id AND p.submission_key=d.submission_key
    WHERE d.actor_id=$1 AND d.landlord_id=$2`,ids);
  const row = rows[0];
  if (!row) return res.json({success:true,data:null,scope:String(ids[1])});
  const media = await db.query('SELECT media_id FROM property_listing_draft_media WHERE actor_id=$1 AND landlord_id=$2',ids);
  res.json({success:true,scope:String(ids[1]),data:{...row.payload,createdPropertyId:row.created_property_id?Number(row.created_property_id):null,revision:row.revision,uploadedMedia:media.rows.map(item=>item.media_id)}});
});

const save = handler(async (req,res,ids) => {
  if (String(req.body.actor) !== String(ids[0]) || String(req.body.scope) !== String(ids[1])) throw Object.assign(new Error('Account or landlord assignment changed. Reopen the listing form.'),{status:409});
  const payload = normalizeDraft(req.body.draft);
  const revision = Number(req.body.revision);
  if (!Number.isInteger(revision) || revision < 0) throw invalid('Invalid draft version.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const params=[...ids,payload.submissionKey,JSON.stringify(payload),revision];
    const result=await client.query(`INSERT INTO property_listing_drafts(actor_id,landlord_id,submission_key,payload,revision)
      SELECT $1,$2,$3,$4::jsonb,1 WHERE $5=0
      ON CONFLICT(actor_id,landlord_id) DO NOTHING RETURNING revision`,params);
    const changed = result.rows[0] || (await client.query(`UPDATE property_listing_drafts SET payload=$4::jsonb,revision=revision+1,updated_at=NOW()
      WHERE actor_id=$1 AND landlord_id=$2 AND submission_key=$3 AND revision=$5 AND $5>0 RETURNING revision`,params)).rows[0];
    if (!changed) throw Object.assign(new Error('This draft changed on another device. Reopen it before continuing.'),{status:409});
    await client.query('DELETE FROM property_listing_draft_media WHERE actor_id=$1 AND landlord_id=$2 AND NOT (media_id=ANY($3::varchar[]))',[...ids,payload.media.map(item=>item.id)]);
    await client.query('COMMIT');
    res.json({success:true,data:{revision:changed.revision}});
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
});

const upload = handler(async (req,res,ids) => {
  const id=req.params.mediaId, file=req.file;
  if (String(req.body.actor)!==String(ids[0])) throw Object.assign(new Error('Account changed.'),{status:409});
  if (!validKey(id) || !file || !allowedMime.has(file.mimetype) || !mimeMatches(file.mimetype,file.buffer)) throw invalid('Invalid media file.');
  const client=await db.connect();
  try {
    await client.query('BEGIN');
    const draft=(await client.query('SELECT submission_key,payload FROM property_listing_drafts WHERE actor_id=$1 AND landlord_id=$2 FOR UPDATE',ids)).rows[0];
    if (!draft || draft.submission_key!==req.body.submission_key || !draft.payload.media.some(item=>item.id===id && item.mimeType===file.mimetype)) throw Object.assign(new Error('Draft media no longer belongs to this draft.'), {status:409});
    const total=(await client.query('SELECT COALESCE(SUM(octet_length(content)),0) AS total FROM property_listing_draft_media WHERE actor_id=$1 AND landlord_id=$2 AND media_id<>$3',[...ids,id])).rows[0].total;
    if (Number(total)+file.size>120*1024*1024) throw invalid('The draft exceeds its 120 MB storage allowance.');
    await client.query(`INSERT INTO property_listing_draft_media(actor_id,landlord_id,media_id,mime_type,content) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(actor_id,landlord_id,media_id) DO NOTHING`,[...ids,id,file.mimetype,file.buffer]);
    await client.query('COMMIT');
    res.json({success:true});
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally {client.release();}
});

const download=handler(async(req,res,ids)=>{
  if (!validKey(req.params.mediaId)) throw invalid('Invalid media identifier.');
  const row=(await db.query('SELECT mime_type,content FROM property_listing_draft_media WHERE actor_id=$1 AND landlord_id=$2 AND media_id=$3',[...ids,req.params.mediaId])).rows[0];
  if(!row)return res.status(404).json({success:false,message:'Media not yet synced.'});
  res.set('X-Content-Type-Options','nosniff');
  res.type(row.mime_type).send(row.content);
});

const remove=handler(async(req,res,ids)=>{
  if(String(req.body.actor)!==String(ids[0]) || String(req.body.scope)!==String(ids[1]) || !validKey(req.body.submissionKey)) throw invalid('Invalid draft removal.');
  const deleted=await db.query('DELETE FROM property_listing_drafts WHERE actor_id=$1 AND landlord_id=$2 AND submission_key=$3 AND revision=$4 RETURNING revision',[...ids,req.body.submissionKey,Number(req.body.revision)||0]);
  if (!deleted.rows.length && (await db.query('SELECT 1 FROM property_listing_drafts WHERE actor_id=$1 AND landlord_id=$2',ids)).rows.length) throw Object.assign(new Error('The draft changed on another device.'),{status:409});
  res.json({success:true});
});

module.exports={get,save,upload,download,remove,normalizeDraft};
