import React, { useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { captureOfficeFingerprint } from '../../services/officeFingerprintCapture';
import LivePassportCaptureModal from '../common/LivePassportCaptureModal';

const base = '/assisted-registration/staff/phone-recovery';
const field = 'mt-1 block w-full rounded-xl border border-slate-300 p-2';
const button = 'rounded-xl border border-blue-800 px-3 py-2 text-sm font-semibold text-blue-900 disabled:opacity-50';

export default function OfficePhoneRecovery({ user }) {
  const [rows, setRows] = useState([]);
  const [caseId, setCaseId] = useState('');
  const [form, setForm] = useState({ accountId: '', newPhone: '', note: '', consentConfirmed: false });
  const [otp, setOtp] = useState('');
  const [review, setReview] = useState({ note: '', evidenceReviewed: false });
  const [consent, setConsent] = useState(false);
  const [capture, setCapture] = useState(false);
  const [photo, setPhoto] = useState('');
  const [sample, setSample] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const scan = useRef(null);
  const selected = rows.find(row => row.id === caseId);
  const owned = selected && String(selected.staff_id) === String(user?.id);
  const endpoint = base + '/' + caseId;
  const load = async () => setRows((await api.get(base)).data.data);
  useEffect(() => {
    let active = true;
    api.get(base).then(result => { if (active) setRows(result.data.data); })
      .catch(() => { if (active) setMessage('Office recovery is unavailable.'); });
    return () => { active = false; scan.current?.abort(); };
  }, []);
  useEffect(() => { setOtp(''); setConsent(false); setSample(''); setReview({ note: '', evidenceReviewed: false }); setPhoto(''); }, [caseId]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  const run = async (action, done, reload = true) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try { await action(); if (reload) await load(); if (done) setMessage(done); }
    catch (error) { setMessage(error.response?.data?.message || error.message || 'Unable to complete this step.'); }
    finally { setBusy(false); }
  };
  const post = (step, data) => api.post(endpoint + '/' + step, data);
  const takeScan = () => run(async () => {
    const controller = new AbortController();
    scan.current = controller;
    let image;
    try { image = await captureOfficeFingerprint(controller.signal); }
    finally { scan.current = null; }
    if (selected.enrolled) await post('fingerprint', { image });
    else if (!sample) { setSample(image); return; }
    else {
      try { await post('fingerprint', { image: sample, confirmation: image, consentConfirmed: consent }); }
      finally { setSample(''); }
    }
    setMessage('Fingerprint step completed.');
  });
  return <section className="rounded-2xl border bg-white p-5">
    <h2 className="font-semibold">Office phone recovery</h2>
    <p className="mt-2 text-sm text-slate-600">For customers who no longer have their old number. Record how you checked existing identity evidence. The customer enters the new-number code privately. A separate Super Admin must approve the case.</p>
    <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={event => {
      event.preventDefault();
      run(async () => { const result = await api.post(base, { accountId: form.accountId, newPhone: form.newPhone, evidenceNote: form.note, consentConfirmed: form.consentConfirmed }); setCaseId(result.data.data.id); setForm({ accountId: '', newPhone: '', note: '', consentConfirmed: false }); }, 'Recovery case opened.');
    }}>
      <label>Customer account ID<input required className={field} inputMode="numeric" value={form.accountId} onChange={e => setForm({ ...form, accountId: e.target.value.trim().replace(/^#/, '') })} /></label>
      <label>New phone number<input required className={field} type="tel" value={form.newPhone} onChange={e => setForm({ ...form, newPhone: e.target.value })} /></label>
      <label className="sm:col-span-2">Identity evidence checked<textarea required className={field} minLength={15} maxLength={1000} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="Describe which records you checked. Keep document numbers and codes out of this note." /></label>
      <label className="flex gap-2 sm:col-span-2"><input required type="checkbox" checked={form.consentConfirmed} onChange={e => setForm({ ...form, consentConfirmed: e.target.checked })} />The customer agrees to open this recovery case.</label>
      <button className={button} disabled={busy}>Open recovery case</button>
    </form>
    <label className="mt-5 block">Open cases<select className={field} value={caseId} disabled={busy} onChange={e => setCaseId(e.target.value)}>
      <option value="">Select a recovery case</option>
      {rows.map(row => <option key={row.id} value={row.id}>{row.full_name} · #{row.user_id}</option>)}
    </select></label>
    {selected && <div className="mt-4 space-y-3 border-t pt-4">
      <p className="text-sm">{selected.evidence_note}</p>
      <ul className="text-sm">
        <li>New number {selected.phone_verified ? 'verified' : 'awaiting OTP'}</li>
        <li>Live face photo {selected.photo_captured ? 'captured' : 'pending'}</li>
        <li>Fingerprint {selected.first_enrollment ? 'ready for first enrollment after approval' : selected.fingerprint_confirmed ? 'matched' : 'pending'}</li>
      </ul>
      {owned && !selected.phone_verified && <>
        <button type="button" className={button} disabled={busy} onClick={() => run(() => post('code'), 'SMS requested. Ask the customer to enter the six-digit code privately.')}>Request new-number code</button>
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          run(async () => { try { await post('verify', { otp }); } finally { setOtp(''); } }, 'New phone number verified.');
        }}>
          <label>Customer code<input className={field} type="password" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} /></label>
          <button className={button} disabled={busy || otp.length !== 6}>Verify new number</button>
        </form>
      </>}
      {owned && !selected.photo_captured && <button type="button" className={button} onClick={() => setCapture(true)}>Capture live face photo</button>}
      {capture && <LivePassportCaptureModal title="Office recovery photo" consentConfirmed
        sessionEndpoint={endpoint + '/photo/session'} uploadEndpoint={endpoint + '/photo'}
        onClose={() => setCapture(false)} onCapture={() => { setCapture(false); void run(load, 'Live photo saved.', false); }} />}
      {owned && selected.photo_captured && selected.phone_verified && !selected.fingerprint_confirmed && <>
        {!selected.enrolled && <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={e => { setConsent(e.target.checked); setSample(''); }} />
          The customer agrees to save their first encrypted fingerprint after approval.</label>}
        <button type="button" className={button} disabled={busy || (!selected.enrolled && !consent)} onClick={takeScan}>
          {selected.enrolled ? 'Match enrolled fingerprint' : sample ? 'Capture second scan of same finger' : 'Capture first scan'}
        </button>
      </>}
      {selected.photo_captured && <button type="button" className={button} disabled={busy} onClick={() => run(async () => {
        const result = await api.get(endpoint + '/photo', { responseType: 'blob' });
        setPhoto(URL.createObjectURL(result.data));
      }, '', false)}>View captured photo</button>}
      {photo && <img className="max-h-56 rounded-xl" alt="Customer face captured for this recovery" src={photo} />}
      {user?.user_type === 'super_admin' && !owned && <div className="space-y-3">
        <label className="flex gap-2"><input type="checkbox" checked={review.evidenceReviewed} onChange={e => setReview({ ...review, evidenceReviewed: e.target.checked })} />I compared the live photo and office evidence with existing account records.</label>
        <label className="block">Decision note<textarea minLength={15} maxLength={1000} className={field} value={review.note} onChange={e => setReview({ ...review, note: e.target.value })} /></label>
        <div className="flex gap-2">
          {['approve', 'reject'].map(decision => <button key={decision} type="button" className={button}
            disabled={busy || review.note.trim().length < 15 || (decision === 'approve' && (!selected.photo_captured || !selected.phone_verified || !selected.fingerprint_confirmed || !review.evidenceReviewed))}
            onClick={() => run(async () => { await post('review', { reviewNote: review.note, evidenceReviewed: review.evidenceReviewed, decision }); setCaseId(''); }, decision === 'approve' ? 'Recovery approved.' : 'Recovery rejected.')}>{decision === 'approve' ? 'Approve recovery' : 'Reject recovery'}</button>)}
        </div>
      </div>}
    </div>}
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}
  </section>;
}
