import React, { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';

const base = '/super/analytics';
const labels = { transport:'Transport', fumigation:'Fumigation', cleaning:'Cleaning' };
const number = value => Number(value ?? 0).toLocaleString('en-NG');
const inputClass = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
const errorText = error => error.response?.data?.message || 'Could not save this update.';

export default function OperationsAnalytics({ operations }) {
  const [mode,setMode] = useState('');
  const [roster,setRoster] = useState({teams:[],members:[]});
  const [userId,setUserId] = useState('');
  const [team,setTeam] = useState('');
  const [action,setAction] = useState('suspend');
  const [category,setCategory] = useState('policy_violation');
  const [reason,setReason] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const loadRoster = useCallback(async () => {
    try { setRoster((await api.get(base+'/fumigator-roster')).data.data); }
    catch(error) { setMessage(errorText(error)); }
  },[]);
  useEffect(() => { if (mode==='roster') void loadRoster(); },[mode,loadRoster]);
  if (!operations) return null;
  const submit=async (event, removeId=null)=>{
    event?.preventDefault();
    setBusy(true);setMessage('');
    try {
      if (mode==='roster') {
        if (removeId) await api.delete(base+'/fumigator-roster/'+removeId);
        else await api.put(base+'/fumigator-roster/'+Number(userId),{team_id:Number(team)});
        await loadRoster();
        setMessage('Roster updated. Refresh Analytics to see the new totals.');
      } else {
        const response=await api.patch(base+'/customer-suspension/'+Number(userId),{action,category,reason});
        setMessage(response.data.message);
        setReason('');
      }
      setUserId('');
    } catch(error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  };
  const workforce = operations.workforce || {};
  const move = operations.move_ins || {};
  const client = operations.client_services;
  const following = client ? [
    ['Rent grace periods', [['Applicants',client.grace.applicants],['Requests',client.grace.requests],['Granted by landlord',client.grace.granted],['Awaiting admin',client.grace.awaiting_admin],['Awaiting landlord',client.grace.awaiting_landlord]]],
    ['State migration', [['Applicants',client.state_moves.applicants],['Requests',client.state_moves.requests],['Approved',client.state_moves.approved],['Applied',client.state_moves.applied],['Pending',client.state_moves.pending]]],
    ['Platform lawyer records', [['Total',client.platform.registered],['Active',client.platform.active],['Approved applicants',client.platform.approved_applicants],['Manual entries',client.platform.manual]]],
    ['Lawyer assistance requests', [['Applicants',client.lawyer_requests.applicants],['Requests',client.lawyer_requests.requests],['Assigned requests',client.lawyer_requests.assigned_requests],['Assigned applicants',client.lawyer_requests.assigned_clients]]],
    ['Paid platform lawyer access', [['Customers with paid access',client.coverage.paid_clients],['With active platform assignment',client.coverage.assigned_clients]]],
  ] : [];

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Service operations and account safety</h2>
      <p className="text-sm text-slate-600">Requests use Nigeria time. The range selector applies to completions, confirmed move-ins and suspension history. Staff and current suspensions are live totals.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(labels).map(([key,label])=>{
          const v=operations.services?.[key]||{};
          return <div key={key} className="rounded-xl bg-slate-50 p-3">
            <h3 className="font-semibold">{label}</h3>
            <p className="mt-2 text-lg font-semibold">{number(v.completed)} completed</p>
            <p className="mt-1 text-sm">Requests today {number(v.today)} · Week {number(v.week)} · Month {number(v.month)}</p>
            {v.completed_date_unknown>0 && <p className="mt-1 text-xs text-slate-600">{number(v.completed_date_unknown)} older completions have no saved completion date.</p>}
          </div>;
        })}
        <div className="rounded-xl bg-slate-50 p-3"><h3 className="font-semibold">Staff</h3>
          <p>Registered drivers {number(workforce.drivers)} · Available {number(workforce.available_drivers)}</p>
          <p>Fumigation teams {number(workforce.fumigation_teams)} · Rostered fumigators {number(workforce.fumigators)}</p></div>
        <div className="rounded-xl bg-slate-50 p-3"><h3 className="font-semibold">Confirmed move-ins</h3>
          <p>Move-ins {number(move.confirmed)} · Unique tenants {number(move.tenants)} · Landlords {number(move.landlords)}</p></div>
        {following.map(([title,values])=><div key={title} className="rounded-xl bg-slate-50 p-3"><h3 className="font-semibold">{title}</h3>{values.map(([label,value])=><p key={label}>{label} {number(value)}</p>)}</div>)}
        {['tenant','landlord'].map(role=>{const v=operations.suspensions?.[role]||{};return <div key={role} className="rounded-xl bg-slate-50 p-3">
          <h3 className="font-semibold capitalize">{role} suspensions</h3>
          <p>Currently suspended for violations {number(v.current_violations)}</p>
          <p>Suspended for violations in range {number(v.period_violations)} · Unclassified in range {number(v.unclassified)}</p>
        </div>;})}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" onClick={()=>{setMode(mode==='roster'?'':'roster');setMessage('');}}>Manage fumigator roster</button>
        <button type="button" className="btn btn-secondary" onClick={()=>{setMode(mode==='suspension'?'':'suspension');setMessage('');}}>Manage customer suspensions</button>
      </div>
      {mode && <form onSubmit={submit} className="space-y-2">
        <label className="block">User ID<input className={inputClass} type="number" min="1" step="1" required value={userId} onChange={e=>setUserId(e.target.value)} /></label>
        {mode==='roster' ? <label className="block">Fumigation team<select className={inputClass} required value={team} onChange={e=>setTeam(e.target.value)}><option value="">Select a team</option>{roster.teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label> : <>
          <label className="block">Action<select className={inputClass} value={action} onChange={e=>setAction(e.target.value)}><option value="suspend">Suspend account</option><option value="classify">Classify an existing suspension</option><option value="restore">Restore account</option></select></label>
          {action!=='restore' && <label className="block">Category<select className={inputClass} value={category} onChange={e=>setCategory(e.target.value)}><option value="policy_violation">Policy violation</option><option value="other">Other reason</option></select></label>}
          <label className="block">Reason<textarea required maxLength={2000} className={inputClass} value={reason} onChange={e=>setReason(e.target.value)} /></label>
        </>}
        <button className="btn btn-primary" disabled={busy}>Save</button>
        {message && <p role="status">{message}</p>}
      </form>}
      {mode==='roster' && roster.members.map(member=><div key={member.user_id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
        <span>{member.full_name} · #{member.user_id} · {member.team_name}</span>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>{if(window.confirm('Remove this worker from the roster?'))void submit(null,member.user_id);}}>Remove from roster</button>
      </div>)}
    </section>
  );
}
