import React,{useEffect,useState} from 'react';
import api from '../../services/api';
import {FeaturePage,FeatureSection,FeatureBadge,FeatureEmpty} from '../../components/common/FeaturePage';
const label=value=>String(value||'Waiting').replace(/_/g,' ');
const kobo = (amount, currency) => amount == null ? 'Amount unavailable'
  : new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(Number(amount) / 100);

function PaymentReconciliation({ report }) {
  if (!report) return null;
  return <FeatureSection title="Paystack reconciliation" description="Compare confirmed payments and recent settlements. Review exceptions before changing a balance or delivering a service.">
    <div className="space-y-4 text-sm">
      <div>
        <h3 className="font-semibold text-slate-900">Payments that need attention</h3>
        {report.payments.length ? <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">{report.payments.map(row =>
          <li key={row.transaction_reference} className="break-words p-3">
            <strong>{row.transaction_reference}</strong> · {label(row.payment_type)} · {kobo(Number(row.amount) * 100, row.currency)}
            <p className="text-slate-600">{label(row.reason)} · {date(row.checked_at)}</p>
          </li>)}</ul> : <p className="mt-1 text-slate-600">No payment exceptions recorded.</p>}
      </div>
      <div>
        <h3 className="font-semibold text-slate-900">Recent settlements</h3>
        {report.settlements.length ? <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">{report.settlements.map(row =>
          <li key={row.settlement_id} className="p-3">
            <strong>Settlement {row.settlement_id}</strong> · {label(row.provider_status)} · {date(row.settlement_date)}
            <p className="text-slate-600">Net {kobo(row.net_kobo, row.currency)} · Fees {kobo(row.fees_kobo, row.currency)} · {row.exception_count} exceptions</p>
          </li>)}</ul> : <p className="mt-1 text-slate-600">No settlements recorded yet.</p>}
      </div>
      {report.exceptions.length > 0 && <div>
        <h3 className="font-semibold text-slate-900">Settlement differences</h3>
        <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">{report.exceptions.map(row =>
          <li key={row.settlement_id + row.transaction_reference + row.reason} className="break-words p-3">
            <strong>{row.transaction_reference}</strong> · Settlement {row.settlement_id} · {label(row.reason)}
          </li>)}</ul>
      </div>}
    </div>
  </FeatureSection>;
}

const date=value=>value?new Date(value).toLocaleString():'Not recorded yet';
export default function BackgroundJobs(){
 const [paymentReport, setPaymentReport] = useState(null);
 const [paymentError, setPaymentError] = useState(false);
 const [capacity,setCapacity]=useState(null);const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const load=async()=>{setLoading(true);try{const r=await api.get('/admin/background-jobs');setData(r.data.data);setError('');api.get('/admin/payment-reconciliation').then(result=>{setPaymentReport(result.data.data);setPaymentError(false);}).catch(()=>setPaymentError(true));api.get('/admin/capacity').then(result=>setCapacity(result.data.data)).catch(()=>setCapacity(null));}catch(e){setError(e.response?.data?.message||'Could not load background jobs.');}finally{setLoading(false);}};
 useEffect(()=>{load();const timer=setInterval(load,15000);return()=>clearInterval(timer);},[]);
 const jobs=data?.jobs||[];
 return <FeaturePage title="Background jobs" eyebrow="Platform operations" description="Check that scheduled tasks are running. A completed check does not mean that every queued message or payment succeeded." backTo="/super-admin" backLabel="Back to Super Admin" actions={<button className="btn btn-secondary" disabled={loading} onClick={load}>{loading?'Refreshing…':'Refresh status'}</button>}>
   {error&&<p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
   {!data&&!error&&<p role="status" className="rounded-xl bg-white p-5 text-sm text-slate-600">Loading scheduler status…</p>}
   {data&&<><div className="grid gap-4 sm:grid-cols-3">{[['Scheduler',data.healthy?'Heartbeat current':'Needs attention'],['Jobs tracked',jobs.length],['Reported failures',jobs.filter(j=>['failed','error'].includes(j.last_status)).length]].map(([title,value])=><section key={title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-sm font-medium text-slate-500">{title}</h2><p className="mt-2 text-xl font-semibold leading-7 text-slate-900">{value}</p></section>)}</div>
   <FeatureSection title="Scheduler worker" description="One worker runs the schedule. Another can take over if it stops." actions={<FeatureBadge tone={data.healthy?'success':'warning'}>{data.healthy?'Running':'Check worker'}</FeatureBadge>}><dl className="grid gap-5 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">Active worker</dt><dd className="mt-1 font-medium text-slate-900">{data.leader?.pm_id??'Not elected'}</dd></div><div><dt className="text-slate-500">Last heartbeat</dt><dd className="mt-1 font-medium text-slate-900">{date(data.leader?.heartbeat_at)}</dd></div></dl></FeatureSection>
   {capacity&&<FeatureSection title="Video and call capacity" description="Current resource headroom and completed video jobs; relay groups are configured endpoints, not a count of active calls.">{capacity.warning&&<p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Capacity pressure detected. New video production may wait to protect active calls and searches.</p>}<dl className="grid gap-4 text-sm sm:grid-cols-3">{[['Video jobs waiting',capacity.queue.find(q=>q.status==='pending')?.count||0],['Video jobs processing',capacity.queue.find(q=>q.status==='processing')?.count||0],['Failed videos',capacity.queue.find(q=>q.status==='failed')?.count||0],['Videos completed in last 24h',capacity.completed_24h],['Available memory (MB)',capacity.available_memory_mb],['Free disk (MB)',capacity.available_disk_mb],['CPU load / cores',Number(capacity.load_1m).toFixed(1)+' / '+capacity.cpu_cores],['Recorded active audio calls',(capacity.calls||[]).find(c=>c.call_type==='audio')?.count||0],['Recorded active video calls',(capacity.calls||[]).find(c=>c.call_type==='video')?.count||0],['Configured relay groups',capacity.relay_groups],['Occupied local relay ports',capacity.relay?capacity.relay.occupiedPorts+' / '+capacity.relay.capacity:'Not measured'],['Relay bandwidth limit',capacity.relay?.bandwidthLimitBytesPerSecond?Math.round(capacity.relay.bandwidthLimitBytesPerSecond*8/1000000)+' Mbps':'Not configured'],['Recent sampled endpoints',capacity.quality?.sampled_endpoints??'Unavailable'],['Direct media endpoints',capacity.quality?.direct_endpoints??'Not sampled'],['Relayed media endpoints',capacity.quality?.relay_endpoints??'Not sampled'],['Sampled screen-sharing calls',capacity.quality?.screen_sharing_calls??'Unavailable'],['Sampled relay outgoing',capacity.quality?Math.round(Number(capacity.quality.sampled_relay_outgoing_bps)/1000)+' kbps':'Unavailable'],['Sampled packet loss',capacity.quality?.avg_loss_percent!=null?Number(capacity.quality.avg_loss_percent).toFixed(2)+'%':'Not sampled'],['Server UDP receive-buffer drops (since boot)',capacity.resources?.udp_buffers?.receive_drops_since_boot??'Unavailable'],['Server UDP send-buffer drops (since boot)',capacity.resources?.udp_buffers?.send_drops_since_boot??'Unavailable'],['Sampled jitter',capacity.quality?.avg_jitter_ms!=null?Number(capacity.quality.avg_jitter_ms).toFixed(1)+' ms':'Not sampled'],['Failed calls (24h)',capacity.quality?.failed_24h??'Unavailable'],['Video admission',capacity.video_capacity_available?'Available':'Waiting for resources']].map(([label,value])=><div key={label}><dt className="text-slate-500">{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl></FeatureSection>}
{capacity?.resources&&<FeatureSection title="Dedicated service resources" description="Services share spare capacity. CPU use is measured between dashboard refreshes; an absent measurement is not zero usage.">
  <p className="mb-4 text-sm text-slate-600">Video worker: {capacity.resources.worker?label(capacity.resources.worker.status):capacity.external_video_workers?'Awaiting worker heartbeat':'Embedded scheduler'} {capacity.resources.worker?.updated_at&&' · '+date(capacity.resources.worker.updated_at)}</p>
  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{capacity.resources.services.map(service=><div key={service.key} className="rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">{service.label}</h3>{service.available?<dl className="mt-3 space-y-2 text-sm"><div>Memory: {service.memory_mb??'Not measured'} MB{service.memory_max_mb!=null?' / '+service.memory_max_mb+' MB maximum':''}</div><div>CPU: {service.cpu_cores_used==null?'Waiting for next measurement':service.cpu_cores_used.toFixed(2)+' cores'}{service.cpu_core_limit!=null?' / '+service.cpu_core_limit+' maximum':''}</div><div>CPU priority weight: {service.cpu_weight??'Not configured'}</div>{service.oom_kills>0&&<p className="text-red-700">Memory-limit terminations: {service.oom_kills}</p>}</dl>:<p className="mt-2 text-sm text-slate-500">Not measured or not running</p>}</div>)}</div>
</FeatureSection>}
{paymentError && <p role="status" className="text-sm text-amber-800">Payment reconciliation results are temporarily unavailable.</p>}
<PaymentReconciliation report={paymentReport} />
<FeatureSection title="Scheduled tasks" description="Results update automatically every 15 seconds.">{jobs.length?<div role="region" aria-label="Scheduled task results" tabIndex={0} className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{['Task','Schedule','Latest result','Last finished'].map(h=><th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{jobs.map(job=><tr key={job.job_key} className="align-top"><td className="max-w-xs break-words px-4 py-4 font-medium text-slate-900">{label(job.job_key)}</td><td className="px-4 py-4 text-slate-600">{job.kind==='interval'?Math.round(Number(job.schedule)/1000)+' seconds':job.schedule}</td><td className="px-4 py-4"><FeatureBadge tone={['failed','error'].includes(job.last_status)?'danger':['succeeded','success','completed'].includes(job.last_status)?'success':'neutral'}>{job.last_status==='registered'?'Waiting for schedule':label(job.last_status)}</FeatureBadge>{job.last_error_code&&<p className="mt-2 break-words text-xs text-red-700">{label(job.last_error_code)}</p>}</td><td className="px-4 py-4 text-slate-600">{date(job.last_finished_at)}</td></tr>)}</tbody></table></div>:<FeatureEmpty title="No scheduled tasks reported" description="Refresh the page after the scheduler registers its tasks."/>}</FeatureSection></>}
 </FeaturePage>;
}
