import React, { useState } from 'react';
import api from '../../services/api';

export default function ChangePhoneNumber({ onChanged }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const reset = () => { setOpen(false); setPhone(''); setCode(''); setChallenge(null); setMessage(''); };
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const { data } = await api.post('/users/profile/phone-change/' + (challenge ? 'verify' : 'start'),
        challenge ? { challengeId: challenge.challengeId, otp: code } : { newPhone: phone });
      if (data.data.step === 'complete') { onChanged(data.data.user); reset(); return; }
      setChallenge(data.data);
      setCode('');
    } catch (error) {
      setMessage(error.response?.data?.message || 'Could not change the phone number. Please try again.');
    } finally { setBusy(false); }
  };
  if (!open) return <button type="button" className="btn btn-outline" onClick={() => setOpen(true)}>Change phone number</button>;
  return <form className="mt-3 space-y-3 rounded-xl border p-4" onSubmit={submit}>
    <p className="text-sm">{challenge
      ? `Enter the code requested for your ${challenge.step === 'old' ? 'current' : 'new'} number ending in ${challenge.phoneHint.slice(-4)}.`
      : 'We’ll verify your current number first, then your new number. If you cannot use your current number, contact Support for office recovery.'}</p>
    {challenge
      ? <label className="block">Six-digit code<input className="input mt-1" required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
      : <label className="block">New phone number<input className="input mt-1" required type="tel" value={phone} onChange={event => setPhone(event.target.value)} /></label>}
    {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="btn btn-primary" disabled={busy || (challenge ? code.length !== 6 : !phone.trim())}>{challenge ? 'Verify code' : 'Request code'}</button>
      <button type="button" className="btn btn-outline" disabled={busy} onClick={reset}>Cancel</button>
    </div>
  </form>;
}
