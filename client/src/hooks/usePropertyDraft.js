import { useEffect, useRef, useState } from 'react';
import { draftStore } from '../services/propertyDraftStore';

const metadata = draft => ({...draft,media:draft.media.map(({file,...item})=>({...item,mimeType:item.mimeType.split(';')[0]}))});
const signature = draft => JSON.stringify(metadata(draft));
const hasContent = draft => !!draft && (draft.media.length || Object.keys(draft.structuredFeatures||{}).length || ['title','description','state_id','lga_name','city','area','full_address','latitude','longitude','rent_amount','amenities'].some(k=>String(draft.form[k]??'').trim()) || draft.form.is_available===false || String(draft.form.property_type||'')!==''&&draft.form.property_type!=='apartment' || ['bedrooms','bathrooms'].some(k=>!['','1'].includes(String(draft.form[k]??''))) || Number(draft.form.parking_spaces)>0 || draft.form.payment_frequency==='monthly');

/** Private per-account draft. Revision checks prevent an older device from
 * overwriting a newer draft. Local writes are independent of network success. */
export default function usePropertyDraft({user,snapshot,restore,reset,initialForm,paused=false}) {
  const hasWork=draft=>hasContent(draft)||!!draft&&Object.keys(initialForm||{}).some(key=>String(draft.form[key]??'')!==String(initialForm[key]??''));
  const [ready,setReady]=useState(false), [status,setStatus]=useState('loading'), [restored,setRestored]=useState(false);
  const state=useRef({key:null,scope:null,revision:0,uploaded:new Set(),lastSynced:null,latest:null,dirty:false,disabled:false,conflict:false});
  const generation=useRef(0), timer=useRef(null), localQueue=useRef(Promise.resolve()), syncQueue=useRef(Promise.resolve());
  const latestCallbacks=useRef({restore,reset}); latestCallbacks.current={restore,reset};
  const active=useRef(false);
  const pausedRef=useRef(paused), syncBusy=useRef(false), uploadAbort=useRef(null), nextSyncAt=useRef(0);
  pausedRef.current=paused;
  useEffect(()=>{if(paused)uploadAbort.current?.abort();},[paused]);
  const saveLocal=()=> {
    const s=state.current;
    if(!s.key||!s.latest||s.disabled)return Promise.resolve();
    const key=s.key, record={draft:s.latest,revision:s.revision,dirty:s.dirty,uploaded:[...s.uploaded],scope:s.scope};
    localQueue.current=localQueue.current.catch(()=>{}).then(()=>draftStore.write(key,record)).catch(()=>{if(active.current)setStatus('local-error');});
    return localQueue.current;
  };
  const sync=()=>{
    const s=state.current, id=generation.current;
    if(!active.current||pausedRef.current||syncBusy.current||Date.now()<nextSyncAt.current||!s.key||!s.latest||s.disabled||s.conflict||!hasWork(s.latest))return;
    syncBusy.current=true;
    nextSyncAt.current=Date.now()+5000;
    syncQueue.current=syncQueue.current.catch(()=>{}).then(async()=>{
      if(!active.current||generation.current!==id||s.disabled||s.conflict||!s.latest)return;
      const draft=s.latest;
      try{
        const sig=signature(draft);
        if(s.lastSynced!==sig){
          const result=await draftStore.save(s.actor,s.scope,s.revision,metadata(draft));
          if(!active.current||generation.current!==id)return;
          if(!result?.success)throw Error('Could not sync draft');
          s.revision=result.data.revision;s.lastSynced=sig;
          s.dirty=signature(s.latest)!==sig;
          await saveLocal();
        }
        for(const item of draft.media){
          if(!active.current||generation.current!==id||s.disabled||pausedRef.current)break;
          if(!s.uploaded.has(item.id)&&item.file){
            const controller=new AbortController();uploadAbort.current=controller;
            const result=await draftStore.upload(s.actor,draft.submissionKey,{...item,mimeType:item.mimeType.split(';')[0]},controller.signal);
            uploadAbort.current=null;
            if(!active.current||generation.current!==id)return;
            if(!result?.success)throw Error('Could not sync capture');
            s.uploaded.add(item.id);await saveLocal();
          }
        }
        if(active.current&&generation.current===id)setStatus(s.dirty||draft.media.some(i=>!s.uploaded.has(i.id))?'local':'synced');
      }catch(error){
        if(active.current&&generation.current===id){if(error.response?.status===429){const retry=Number(error.response.headers?.['retry-after']);nextSyncAt.current=Date.now()+(Number.isFinite(retry)&&retry>0?retry*1000:60000);}s.conflict=error.response?.status===409;setStatus(s.conflict?'conflict':'local');}
      }
    }).finally(()=>{syncBusy.current=false;uploadAbort.current=null;});
  };
  useEffect(()=>{
    const id=++generation.current;active.current=true;nextSyncAt.current=0;
    state.current={key:null,scope:null,revision:0,uploaded:new Set(),lastSynced:null,latest:null,dirty:false,disabled:false,conflict:false};
    setReady(false);setStatus('loading');setRestored(false);latestCallbacks.current.reset();
    if(!user?.id){setReady(true);setStatus('local-error');return;}
    (async()=>{
      const remote=await draftStore.get().catch(()=>null);
      if(!active.current||generation.current!==id)return;
      const scope=remote?.scope||(user.user_type==='landlord'?String(user.id):null);
      if(!scope){setReady(true);setStatus('local-error');return;}
      const key=String(user.id)+'_'+scope;
      const local=await draftStore.read(key).catch(()=>null);
      if(!active.current||generation.current!==id)return;
      const s=state.current;s.key=key;s.scope=scope;s.actor=String(user.id);
      const cloud=remote?.data;
      if(local?.deleted){
        if(!remote?.success){setReady(true);setStatus('local');return;}
        if(cloud?.submissionKey===local.deleted.submissionKey && cloud.revision===local.deleted.revision){try{await draftStore.remove(s.actor,scope,cloud.revision,cloud.submissionKey);}catch{setStatus('local');setReady(true);return;}}
        if(!cloud||cloud.submissionKey===local.deleted.submissionKey){await draftStore.clear(key).catch(()=>{});setReady(true);setStatus('empty');return;}
      }
      let draft=null;
      if(local?.draft && local.dirty){
        draft=local.draft;s.revision=local.revision||0;s.uploaded=new Set(local.uploaded||[]);s.dirty=true;
        if(cloud?.submissionKey===draft.submissionKey){for(const item of draft.media){if(!item.file&&(cloud.uploadedMedia||[]).includes(item.id))item.file=await draftStore.download(item,key).catch(()=>null);}}
        s.conflict=!!(cloud&&(cloud.submissionKey!==draft.submissionKey||cloud.revision!==s.revision))||!!(remote?.success&&!cloud&&s.revision>0);
      }else if(cloud){
        s.revision=cloud.revision;s.uploaded=new Set(cloud.uploadedMedia||[]);const localMedia=new Map((local?.draft?.submissionKey===cloud.submissionKey?local.draft.media:[]).map(x=>[x.id,x]));
        const media=[];
        for(const item of cloud.media||[]){
          const old=localMedia.get(item.id);
          const file=old?.file|| (s.uploaded.has(item.id)?await draftStore.download(item,key).catch(()=>null):null);
          media.push({...item,file});
        }
        draft={...cloud,media};delete draft.revision;delete draft.uploadedMedia;s.lastSynced=signature(draft);
      }else if(local?.draft && !remote?.success){draft=local.draft;s.revision=local.revision||0;s.uploaded=new Set(local.uploaded||[]);s.dirty=!!local.dirty;}
      if(!active.current||generation.current!==id)return;
      if(draft){s.latest=draft;latestCallbacks.current.restore(draft);setRestored(true);await saveLocal();}
      if(!active.current||generation.current!==id)return;
      setStatus(s.conflict?'conflict':draft?'local':'empty');setReady(true);
    })().catch(()=>{if(active.current&&generation.current===id){setStatus('local-error');setReady(true);}});
    return()=>{active.current=false;clearTimeout(timer.current);uploadAbort.current?.abort();};
  },[user?.id,user?.user_type]);
  useEffect(()=>{
    const s=state.current;
    if(!ready||!s.key||s.disabled||!snapshot)return;
    if(!hasWork(snapshot)&&!s.latest)return;
    if(s.latest&&signature(s.latest)===signature(snapshot))return;
    s.latest=snapshot;s.dirty=true;
    setStatus(s.conflict?'conflict':'local');void saveLocal();
    clearTimeout(timer.current);timer.current=setTimeout(sync,1800);
    return()=>clearTimeout(timer.current);
  },[ready,snapshot]);
  useEffect(()=>{
    if(!ready)return;
    const interval=setInterval(()=>{const s=state.current;if(s.dirty||s.latest?.media.some(i=>i.file&&!s.uploaded.has(i.id)))sync();},15000);
    return()=>clearInterval(interval);
  },[ready]);
  const clear=async({submitted=false}={})=>{
    const s=state.current;
    if(!s.key){latestCallbacks.current.reset();return true;}
    s.disabled=true;clearTimeout(timer.current);uploadAbort.current?.abort();await syncQueue.current.catch(()=>{});await localQueue.current.catch(()=>{});
    const draft=s.latest;
    try{
      if(s.conflict&&!submitted)throw Error('Another device changed the draft');
      if(draft&&s.revision>0){const result=await draftStore.remove(s.actor,s.scope,s.revision,draft.submissionKey);if(!result?.success)throw Error('Could not remove draft');}
      await draftStore.clear(s.key);
    }catch(error){
      if(!submitted){s.disabled=false;setStatus('conflict');return false;}
      if(draft)await draftStore.write(s.key,{deleted:{submissionKey:draft.submissionKey,revision:s.revision}}).catch(()=>{});
    }
    s.latest=null;s.revision=0;s.lastSynced=null;s.dirty=false;s.uploaded.clear();setRestored(false);setStatus('empty');
    if(!submitted){latestCallbacks.current.reset();s.disabled=false;}
    return true;
  };
  const useServerCopy=async()=>{
    const s=state.current;
    const id=generation.current;
    try{
      const remote=await draftStore.get();
      if(!remote?.success||remote.scope!==s.scope||generation.current!==id||!active.current)return false;
      const cloud=remote.data;
      if(!cloud){await draftStore.clear(s.key);s.latest=null;s.revision=0;s.lastSynced=null;s.dirty=false;s.conflict=false;s.uploaded.clear();latestCallbacks.current.reset();setRestored(false);setStatus('empty');return true;}
      const localMedia=new Map((s.latest?.submissionKey===cloud.submissionKey?s.latest.media:[]).map(item=>[item.id,item]));
      const uploaded=new Set(cloud.uploadedMedia||[]),media=[];
      for(const item of cloud.media||[]){const file=localMedia.get(item.id)?.file||(uploaded.has(item.id)?await draftStore.download(item,s.key).catch(()=>null):null);media.push({...item,file});}
      if(generation.current!==id||!active.current)return false;
      const draft={...cloud,media};delete draft.revision;delete draft.uploadedMedia;
      s.latest=draft;s.revision=cloud.revision;s.uploaded=uploaded;s.lastSynced=signature(draft);s.dirty=false;s.conflict=false;
      latestCallbacks.current.restore(draft);await saveLocal();setRestored(true);setStatus('synced');return true;
    }catch{return false;}
  };
  return {ready,status,restored,clear,useServerCopy,continueEditing:()=>setRestored(false)};
}
