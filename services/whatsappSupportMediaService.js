const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {mkdtemp,writeFile,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const db=require('../config/middleware/database');
const {canAccess}=require('./whatsappSupportService');
const {configuredPhoneNumberIds}=require('../config/utils/whatsappPolicy');

const maxBytes=16*1024*1024;
const mediaTypes={
  'audio/aac':'audio','audio/amr':'audio','audio/mp4':'audio','audio/mpeg':'audio','audio/ogg':'audio',
  'video/mp4':'video','video/3gpp':'video'
};
let mediaRequests=0,conversions=0;
const fail=(status,message)=>Object.assign(new Error(message),{status});

function attachmentFor(message,businessPhoneId){
  const kind=message.type;
  if(kind!=='audio'&&kind!=='video')return null;
  const item=message[kind],id=String(item?.id||''),mime=String(item?.mime_type||'').split(';')[0].trim().toLowerCase();
  if(!/^[0-9]{1,30}$/.test(id)|| (mime&&mediaTypes[mime]!==kind))return null;
  return {id,kind,businessPhoneId};
}

async function boundedBody(response){
  const size=Number(response.headers.get('content-length'));
  if(size>maxBytes)throw fail(413,'This WhatsApp file is too large to play.');
  const chunks=[];
  let total=0;
  for await(const chunk of response.body){
    total+=chunk.length;
    if(total>maxBytes)throw fail(413,'This WhatsApp file is too large to play.');
    chunks.push(chunk);
  }
  if(!total)throw fail(502,'WhatsApp returned an empty file.');
  return Buffer.concat(chunks,total);
}

function metaMediaUrl(value){
  let url;
  try{url=new URL(value);}catch{return null;}
  if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
  if(!['lookaside.fbsbx.com','lookaside.facebook.com'].includes(url.hostname)&&!url.hostname.endsWith('.fbcdn.net'))return null;
  return url;
}

async function playbackFile(content,mime,kind){
  if(['audio/mpeg','audio/mp4','video/mp4'].includes(mime))return {content,mime};
  if(conversions>=1)throw fail(503,'Another WhatsApp file is being prepared. Try again shortly.');
  conversions++;
  let directory;
  try {
    directory=await mkdtemp(path.join(tmpdir(),'rentalhub-wa-media-'));
    const input=path.join(directory,'incoming');
    const output=path.join(directory,kind==='audio'?'reply.mp3':'reply.mp4');
    await writeFile(input,content,{mode:0o600});
    const codecs=kind==='audio'?['-vn','-c:a','libmp3lame','-b:a','64k']:
      ['-vf','scale=trunc(min(iw\\,960)/2)*2:-2','-c:v','libx264','-pix_fmt','yuv420p','-preset','ultrafast','-c:a','aac','-movflags','+faststart'];
    await promisify(execFile)('/usr/bin/ffmpeg',
      ['-nostdin','-v','error','-threads','1','-filter_threads','1','-protocol_whitelist','file','-f',{'audio/ogg':'ogg','audio/aac':'aac','audio/amr':'amr','video/3gpp':'mov'}[mime],'-i',input,
        '-map_metadata','-1','-map_chapters','-1',...codecs,'-threads','1','-fs',String(maxBytes),output],
      {timeout:18000,maxBuffer:32768,windowsHide:true});
    const converted=await readFile(output);
    if(!converted.length||converted.length>=maxBytes)throw Error('Invalid playback output');
    return {content:converted,mime:kind==='audio'?'audio/mpeg':'video/mp4'};
  }catch{
    throw fail(422,'This file could not be prepared for playback. Ask the customer to resend it.');
  }finally{
    conversions--;
    if(directory)await rm(directory,{recursive:true,force:true}).catch(()=>{});
  }
}

async function getAttachment(actor,ticketId,messageId,{query=db.query.bind(db),request=fetch,env=process.env}={}){
  const ticket=(await query('SELECT * FROM support_tickets WHERE id=$1 AND whatsapp_phone IS NOT NULL',[ticketId])).rows[0];
  if(!ticket||!canAccess(actor,ticket))throw fail(404,'Conversation not found.');
  const item=(await query('SELECT whatsapp_media_id,whatsapp_media_kind,whatsapp_media_phone_id FROM support_ticket_replies WHERE id=$1 AND ticket_id=$2 AND is_admin=FALSE',[messageId,ticketId])).rows[0];
  if(!item?.whatsapp_media_id)throw fail(404,'This message has no playable attachment.');
  const {whatsapp_media_id:id,whatsapp_media_kind:kind,whatsapp_media_phone_id:phoneId}=item;
  if(!/^[0-9]{1,30}$/.test(id)||!/^[0-9]{1,30}$/.test(phoneId)||!configuredPhoneNumberIds(env).has(phoneId))throw fail(404,'This attachment is unavailable.');
  if(!env.WHATSAPP_META_TOKEN)throw fail(503,'WhatsApp media is temporarily unavailable.');
  if(mediaRequests>=4)throw fail(503,'WhatsApp media is busy. Try again shortly.');
  mediaRequests++;
  try {
    const version=/^v\d+\.\d+$/.test(env.WHATSAPP_GRAPH_API_VERSION||'')?env.WHATSAPP_GRAPH_API_VERSION:'v27.0';
    const headers={Authorization:'Bearer '+env.WHATSAPP_META_TOKEN};
    const options={headers,redirect:'error',signal:AbortSignal.timeout(15000)};
    const metadata=await request('https://graph.facebook.com/'+version+'/'+id+'?phone_number_id='+phoneId,options);
    if([400,404].includes(metadata.status))throw fail(404,'This WhatsApp file has expired. Ask the customer to resend it.');
    if(!metadata.ok)throw fail(502,'WhatsApp could not provide this file.');
    const info=await metadata.json();
    const mime=String(info.mime_type||'').split(';')[0].trim().toLowerCase();
    const url=metaMediaUrl(info.url);
    if(!url||mediaTypes[mime]!==kind)throw fail(415,'This WhatsApp file type cannot be played.');
    if(Number(info.file_size)>maxBytes)throw fail(413,'This WhatsApp file is too large to play.');
    const download=await request(url,options);
    if(!download.ok)throw fail(502,'WhatsApp could not provide this file.');
    const received=String(download.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
    if(received&&received!==mime&&received!=='application/octet-stream')throw fail(415,'WhatsApp returned an unexpected file type.');
    return await playbackFile(await boundedBody(download),mime,kind);
  }catch(error){
    if(error.status)throw error;
    throw fail(502,'The WhatsApp file is temporarily unavailable.');
  }finally{mediaRequests--;}
}
module.exports={attachmentFor,getAttachment,metaMediaUrl};
