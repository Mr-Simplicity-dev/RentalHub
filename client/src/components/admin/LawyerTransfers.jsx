import React, { useState } from 'react';
import api from '../../services/api';

const base='/legal/internal/lawyer-transfers';
const errorText=error=>error.response?.data?.message||'Could not save the assignment request.';
const input='w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

export default function LawyerTransfers(){
 const [open,setOpen]=useState(false);
 const [data,setData]=useState(null);
 const [id,setId]=useState('');
 const [candidate,setCandidate]=useState(null);
 const [lawyer,setLawyer]=useState('');
 const [reason,setReason]=useState('');
 const [notes,setNotes]=useState({});
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const run=async fn=>{setBusy(true);setNotice('');try{await fn();}catch(error){setNotice(errorText(error));}finally{setBusy(false);}};
 const load=async()=>setData((await api.get(base)).data);
 const find=event=>{event.preventDefault();setCandidate(null);setLawyer('');void run(async()=>setCandidate((await api.get(base+'/candidates/'+Number(id))).data.data));};
 const submit=event=>{event.preventDefault();void run(async()=>{
  await api.post(base,{client_id:candidate.customer.id,lawyer_id:Number(lawyer),reason:reason.trim()});
  setCandidate(null);setId('');setReason('');await load();setNotice('Sent to Super Admin for approval.');
 });};
 const review=(row,decision)=>void run(async()=>{await api.patch(base+'/'+row.id,{decision,note:notes[row.id]?.trim()});await load();setNotice(decision==='approved'?'Assignment approved. The lawyers were notified.':'Assignment request rejected.');});
 return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
  <button type="button" className="btn btn-secondary" aria-expanded={open} onClick={()=>{setOpen(!open);if(!open)void run(load);}}>Internal lawyer assignments</button>
  {open && <>
   <p className="text-sm text-slate-600">Send a new assignment or transfer to Super Admin. Existing case assignments stay with their case teams.</p>
   {notice&&<p role="status" className="text-sm">{notice}</p>}
   <form onSubmit={find} className="flex flex-wrap items-end gap-2">
    <label className="min-w-32 flex-1">Customer ID<input type="number" min="1" step="1" required className={input} value={id} onChange={e=>{setId(e.target.value);setCandidate(null);}} /></label>
    <button className="btn btn-secondary" disabled={busy}>Find customer</button>
   </form>
   {candidate&&<form onSubmit={submit} className="space-y-2">
    <p><strong>{candidate.customer.full_name}</strong> · {candidate.customer.state||'Area not saved'}</p>
    <p>Current platform lawyer {candidate.assigned?.full_name||'Unassigned'}</p>
    <label className="block">New lawyer<select required className={input} value={lawyer} onChange={e=>setLawyer(e.target.value)}>
     <option value="">Choose a lawyer</option>{candidate.lawyers.map(l=><option key={l.id} value={l.id}>{l.full_name}</option>)}
    </select></label>
    {!candidate.lawyers.length&&<p>No other eligible platform lawyers for this customer.</p>}
    <label className="block">Reason<textarea className={input} maxLength={1000} required value={reason} onChange={e=>setReason(e.target.value)} /></label>
    <button className="btn btn-primary" disabled={busy||!lawyer||!reason.trim()}>Request approval</button>
   </form>}
   {data?.data.map(row=><article key={row.id} className="space-y-2 rounded-lg border p-3 text-sm">
    <p><strong>{row.client_name}</strong> · {row.client_state||'Area not saved'} · {row.status}</p>
    <p>{row.previous_lawyer||'Unassigned'} → {row.proposed_lawyer}</p><p>{row.reason}</p>
    {row.decision_note&&<p>Review note {row.decision_note}</p>}
    {data.can_review&&row.status==='pending'&&<>
     <label className="block">Review note<input className={input} value={notes[row.id]||''} maxLength={1000} onChange={e=>setNotes(p=>({...p,[row.id]:e.target.value}))}/></label>
     <div className="flex gap-2"><button type="button" className="btn btn-primary" disabled={busy||!notes[row.id]?.trim()} onClick={()=>review(row,'approved')}>Approve</button>
     <button type="button" className="btn btn-secondary" disabled={busy||!notes[row.id]?.trim()} onClick={()=>review(row,'rejected')}>Reject</button></div>
    </>}
   </article>)}
  </>}
 </section>;
}
