import '../ConnectionJourney.css';
import {WhatsAppCallsPanel,WhatsAppAttachment} from '../../components/admin/WhatsAppMedia';
import {FeaturePage,FeatureBadge,FeatureEmpty} from '../../components/common/FeaturePage';
import InputDialog from '../../components/common/InputDialog';
import SupportCustomerCard from '../../components/admin/SupportCustomerCard';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useAuth} from '../../hooks/useAuth';
import api from '../../services/api';
function mergeMessages(older,newer){
  const messages=new Map([...older,...newer].map(message=>[String(message.id),message]));
  return Array.from(messages.values()).sort((a,b)=>Number(a.id)-Number(b.id));
}
export default function WhatsAppSupport(){
 const {user}=useAuth(),[loadedFor,setLoadedFor]=useState(user?.id),[items,setItems]=useState([]),[active,setActive]=useState(null),[agents,setAgents]=useState([]),[text,setText]=useState(''),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[search,setSearch]=useState(''),[mine,setMine]=useState(false),[older,setOlder]=useState(null);
 const [replaceDraft,setReplaceDraft]=useState(false);
 const [saving,setSaving]=useState(false);
 const [statusNotice,setStatusNotice]=useState('');
 const savingRef=useRef(false),historyRequest=useRef(0);
 const [replyTo,setReplyTo]=useState(null);
 const [jump,setJump]=useState(null);
 const composer=useRef(null);
 const lastSignal=useRef({});
 const selected=useRef(null),key=useRef(null),scope=useRef(user?.id);scope.current=user?.id;
 const senior=['super_admin','super_support_admin'].includes(user?.user_type),allowed=senior||['state_support_admin','lga_support_admin','zonal_support_admin'].includes(user?.user_type);
 const load=useCallback(async()=>{const actor=scope.current;try{const r=await api.get('/whatsapp-support',{params:{status,q:search,assigned:mine?'me':''}});if(actor===scope.current)setItems(r.data.data||[]);}catch(e){if(actor===scope.current)setError(e.response?.data?.message||'Could not load support. Check your connection and retry.');}},[status,search,mine]);
 const open=useCallback(async(id,keep=false)=>{const actor=scope.current;selected.current=id;const request=++historyRequest.current;try{const r=await api.get('/whatsapp-support/'+id);if(actor!==scope.current||selected.current!==id||historyRequest.current!==request)return;const incoming=r.data.data;setActive(current=>keep&&current?.ticket.id===id?{...incoming,messages:mergeMessages(current.messages,incoming.messages)}:incoming);if(!keep){setStatusNotice('');setText('');setReplyTo(null);setJump(null);setConfirmed(false);key.current=null;setOlder(incoming.older_cursor);}}catch(e){if(actor===scope.current)setError(e.response?.data?.message||'Could not load conversation. Retry.');}},[]);
 useEffect(()=>{setLoadedFor(user?.id);setItems([]);setActive(null);selected.current=null;setText('');setReplyTo(null);setJump(null);setConfirmed(false);key.current=null;setError('');if(!allowed)return;load();if(senior)api.get('/whatsapp-support/agents').then(r=>setAgents(r.data.data||[])).catch(()=>{});},[user?.id,allowed,senior,load]);
 useEffect(()=>{if(!allowed)return;const refresh=()=>{load();if(selected.current)open(selected.current,true);};const timer=setInterval(()=>{if(document.visibilityState==='visible')refresh();},10000);window.addEventListener('online',refresh);window.addEventListener('focus',refresh);return()=>{clearInterval(timer);window.removeEventListener('online',refresh);window.removeEventListener('focus',refresh);};},[allowed,load,open]);
 const action=async body=>{
  if(savingRef.current||!active)return;
  const id=active.ticket.id,actor=scope.current;
  savingRef.current=true;setSaving(true);setError('');setStatusNotice('');
  try{
   const result=await api.patch('/whatsapp-support/'+id,body,{timeout:12000});
   if(actor!==scope.current||selected.current!==id)return;
   const ticket=result.data?.data;
   if(ticket){
    ++historyRequest.current;
    setActive(current=>current?.ticket.id===id?{...current,ticket}:current);
   }else await open(id,true);
   if(body.status)setStatusNotice(body.status==='resolved'?'Conversation resolved.':body.status==='open'?'Conversation reopened.':'Conversation status updated.');
   void load();
  }catch(e){if(actor===scope.current&&selected.current===id)setError(e.response?.data?.message||'Could not save the change. Please try again.');}
  finally{savingRef.current=false;setSaving(false);}
 };
 const send=async()=>{if(busy||!text.trim()||!confirmed)return;setBusy(true);setError('');const id=active.ticket.id;try{if(!key.current)key.current=(await api.get('/whatsapp-support/send-key')).data.data.request_id;const r=await api.post('/whatsapp-support/'+id+'/reply',{request_id:key.current,message:text,human_confirmed:true,purpose:'support',...(replyTo?{reply_to_id:replyTo.id}:{})});if(!r.data.success)throw Error(r.data.message);setText('');setReplyTo(null);setConfirmed(false);key.current=null;await open(id,true);await load();}catch(e){setError(e.response?.data?.message||e.message||'Send failed. Retry uses the same identifier. Check history first.');await open(id,true);}finally{setBusy(false);}};
 const signalTyping=value=>{
  const ticket=active?.ticket;
  if(!value.trim()||!ticket?.window_open||ticket.whatsapp_mode!=='human')return;
  const now=Date.now(),id=user?.id+':'+ticket.id;
  if(lastSignal.current.id===id&&now-lastSignal.current.at<23000)return;
  lastSignal.current={id,at:now};
  api.post('/whatsapp-support/'+ticket.id+'/typing').catch(()=>{});
 };
 const olderMessages=async()=>{
  const id=active.ticket.id,actor=scope.current;
  try{
   const r=await api.get('/whatsapp-support/'+id,{params:{before:older}});
   if(selected.current!==id||scope.current!==actor)return;
   setActive(current=>({...current,messages:mergeMessages(r.data.data.messages,current.messages)}));
   setOlder(r.data.data.older_cursor);
  }catch{if(selected.current===id&&scope.current===actor)setError('Could not load older messages. Retry.');}
 };
 const openOriginal=async messageId=>{
  const id=active.ticket.id,actor=scope.current;
  if(!active.messages.some(message=>String(message.id)===String(messageId))){
   try{
    const r=await api.get('/whatsapp-support/'+id+'/messages/'+messageId);
    if(selected.current!==id||scope.current!==actor)return;
    setActive(current=>({...current,messages:mergeMessages([r.data.data],current.messages)}));
   }catch{if(selected.current===id&&scope.current===actor)setError('The original WhatsApp message is unavailable.');return;}
  }
  setJump({id:messageId});
 };
 useEffect(()=>{
  if(!jump)return;
  const message=document.getElementById('whatsapp-message-'+jump.id);
  message?.scrollIntoView?.({block:'nearest',behavior:'smooth'});
  message?.focus({preventScroll:true});
 },[jump]);
 const selectReply=message=>{
  if(busy||key.current)return;
  setReplyTo(message);
  composer.current?.focus();
 };
 if(!allowed)return <p role="alert">Support staff access required.</p>;
 if(loadedFor!==user?.id)return <p>Loading support…</p>;
 return <FeaturePage className="connection-workspace" title="WhatsApp human support" eyebrow="Support operations" description="Customer messages from WhatsApp. Location prompts are automatic; replies are written by staff. AI is paused. Marketing stays separate." actions={<FeatureBadge tone="success">Human support inbox</FeatureBadge>}>
   {error&&<div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><span>{error}</span><button className="font-semibold underline" onClick={()=>{setError('');load();if(selected.current)open(selected.current,true);}}>Refresh / retry</button></div>}
   <WhatsAppCallsPanel key={user?.id}/>
   <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[minmax(0,1fr)_minmax(160px,220px)_auto] sm:items-end"><label className="min-w-0 text-sm font-medium text-slate-700">Search conversations<input aria-label="Search conversations" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search subject or ticket number" className="input mt-2"/></label><label className="text-sm font-medium text-slate-700">Status<select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value)} className="input mt-2"><option value="">All statuses</option>{['open','in_progress','pending','resolved','closed'].map(s=><option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}</select></label><label className="flex min-h-11 items-center gap-3 text-sm text-slate-700"><input type="checkbox" checked={mine} onChange={e=>setMine(e.target.checked)} className="h-4 w-4 rounded border-slate-300"/>Assigned to me</label></div>
   <div className="grid items-start gap-5 md:grid-cols-[minmax(220px,1fr)_minmax(0,2fr)]"><section aria-label="Conversation list" className={'min-w-0 space-y-3 '+(active?'hidden md:block':'')}>{!items.length&&<FeatureEmpty title="No matching conversations" description="Try another search or status. New WhatsApp support requests will appear here."/>}{items.map(t=><button key={t.id} onClick={()=>open(t.id)} aria-current={active?.ticket.id===t.id?'true':undefined} className={'w-full rounded-2xl border p-4 text-left transition '+(active?.ticket.id===t.id?'border-blue-300 bg-blue-50 ring-1 ring-blue-100':'border-slate-200 bg-white hover:border-blue-200')}><strong className="block text-sm text-slate-900">#{t.id} · {t.phone_hint}</strong><div className="mt-2 flex flex-wrap items-center gap-2"><FeatureBadge tone={t.status==='open'?'warning':t.status==='resolved'?'success':'neutral'}>{t.status.replace(/_/g,' ')}</FeatureBadge><span className="text-xs text-slate-500">{t.agent_name||'Unassigned'}</span><span className="text-xs text-slate-500">{[t.state,t.lga].filter(Boolean).join(' · ')||'Location requested'}</span></div><p className="mt-3 line-clamp-2 break-words text-sm leading-6 text-slate-600">{t.last_message}</p></button>)}</section>
   {!active&&<div className="hidden md:block"><FeatureEmpty title="Choose a conversation" description="Select a customer request to read its history and reply."/></div>}
   {active&&<section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><button className="mb-4 min-h-11 text-sm font-medium text-blue-800 md:hidden" onClick={()=>{selected.current=null;setActive(null);}}>← Back to conversations</button><header className="border-b border-slate-100 pb-4"><h2 className="text-lg font-semibold text-slate-900">Conversation #{active.ticket.id}</h2><p className="mt-1 break-words text-sm leading-6 text-slate-500">{active.ticket.identity}</p><p className="mt-1 text-sm text-slate-600">{[active.ticket.state,active.ticket.lga].filter(Boolean).join(' · ')||'Waiting for customer location'}{active.ticket.whatsapp_escalation_stage&&active.ticket.whatsapp_escalation_stage!=='location'?' · '+active.ticket.whatsapp_escalation_stage.replace(/_/g,' '):''}</p><div className="mt-3"><FeatureBadge tone={active.ticket.window_open?'success':'warning'}>{active.ticket.window_open?'24-hour reply window open':'Reply window closed — ask customer to message again'}</FeatureBadge></div></header>
     <SupportCustomerCard ticketId={active.ticket.id} whatsapp/>
     <div className="my-5 grid gap-3 sm:grid-cols-2">{senior&&<label className="min-w-0 text-sm font-medium text-slate-700">Assigned support agent<select aria-label="Assign support agent" value={active.ticket.assigned_to||''} onChange={e=>action({assigned_to:Number(e.target.value)||null})} disabled={saving} className="input mt-2"><option value="">Unassigned</option>{agents.map(a=><option key={a.id} value={a.id}>{a.full_name} ({a.user_type})</option>)}</select></label>}<label className="text-sm font-medium text-slate-700">Conversation status<select aria-label="Conversation status" value={active.ticket.status} onChange={e=>action({status:e.target.value})} disabled={saving} className="input mt-2">{['open','in_progress','pending','resolved','closed'].map(s=><option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}</select></label></div>
     <div className="mb-4 flex flex-wrap items-center gap-3">
       <button type="button" className="btn btn-secondary" disabled={saving} onClick={()=>action({status:['resolved','closed'].includes(active.ticket.status)?'open':'resolved'})}>{saving?'Saving…':['resolved','closed'].includes(active.ticket.status)?'Reopen conversation':'Resolve conversation'}</button>
       <p role="status" className="text-sm text-slate-600">{statusNotice}</p>
     </div>
     {older&&<button onClick={olderMessages} className="mb-3 min-h-11 text-sm font-medium text-blue-800 underline">Load older messages</button>}
     <div aria-label="Conversation history" className="max-h-[55vh] space-y-3 overflow-y-auto overscroll-contain rounded-xl border border-slate-100 bg-slate-50 p-3">{active.messages.map(m=><article key={m.id} id={'whatsapp-message-'+m.id} tabIndex={-1} className={'rounded-xl p-3 '+(m.is_admin?'border border-blue-100 bg-blue-50':'border border-slate-200 bg-white')}><strong className="text-xs font-semibold text-slate-600">{m.is_admin?(m.author_name||'Amana RentalHub NG support'):'WhatsApp customer'}</strong>{m.quoted_message&&(m.quoted_message.id?<button type="button" onClick={()=>openOriginal(m.quoted_message.id)} className="mt-2 block w-full rounded-md border-l-4 border-blue-400 bg-white/80 px-3 py-2 text-left text-sm"><strong>{m.quoted_message.author_name||'Original message'}</strong><span className="mt-1 line-clamp-2 block break-words">{m.quoted_message.preview}</span></button>:<p className="mt-2 text-sm italic text-slate-500">Original message unavailable</p>)}<p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">{m.message}</p>{m.media_kind&&<WhatsAppAttachment ticketId={active.ticket.id} message={m}/>}<p className="mt-2 text-xs text-slate-500">{new Date(m.created_at).toLocaleString()} · {m.whatsapp_delivery||'recorded'}</p>{m.can_quote&&active.ticket.window_open&&active.ticket.whatsapp_mode==='human'&&<button type="button" onClick={()=>selectReply(m)} disabled={busy||Boolean(key.current)} className="mt-1 min-h-10 text-sm font-semibold text-blue-800">Reply</button>}</article>)}</div>
     {replyTo&&<div className="mt-5 flex items-start justify-between gap-3 rounded-lg border-l-4 border-blue-400 bg-blue-50 p-3 text-sm"><div className="min-w-0"><strong>Replying to {replyTo.author_name||'message'}</strong><p className="line-clamp-2 break-words">{replyTo.message}</p></div><button type="button" disabled={busy||Boolean(key.current)} onClick={()=>setReplyTo(null)} className="shrink-0 text-blue-900 underline">Remove quote</button></div>}
     <label className="mt-5 block text-sm font-medium text-slate-800">Manual support reply<textarea ref={composer} aria-label="Manual support reply" value={text} maxLength={3000} onChange={e=>{if(key.current){setError('A send was already attempted. Check history before composing another message.');return;}setText(e.target.value);signalTyping(e.target.value);}} disabled={busy} rows={4} className="input mt-2 resize-y"/></label><p className="mt-1 text-right text-xs text-slate-400">{text.length} / 3,000</p>
     <label className="my-4 flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm leading-6 text-slate-600"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300"/>I wrote this support reply myself. It contains no marketing or promotion.</label>
     <div className="flex flex-wrap gap-3"><button disabled={busy||!confirmed||!text.trim()||!active.ticket.window_open||active.ticket.whatsapp_mode!=='human'} onClick={send} className="btn btn-primary">{busy?'Sending…':key.current?'Check / retry same send':'Send human reply'}</button>{key.current&&!busy&&<button className="btn btn-secondary" onClick={()=>setReplaceDraft(true)}>Start another reply</button>}</div>
   </section>}</div>
   <InputDialog isOpen={replaceDraft} title="Start another reply?" message="Check the recorded delivery status first. A previous send may already have reached the customer." confirmText="Start another reply" cancelText="Keep draft" onCancel={()=>setReplaceDraft(false)} onConfirm={()=>{key.current=null;setText('');setReplyTo(null);setConfirmed(false);setError('');setReplaceDraft(false);}}/>
 </FeaturePage>;
}
