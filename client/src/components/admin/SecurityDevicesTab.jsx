import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { FaChevronDown, FaSearch, FaShieldAlt } from 'react-icons/fa';
import api from '../../services/api';
import { FeatureBadge, FeatureEmpty, FeatureSection } from '../common/FeaturePage';

const formatWhen = value => value ? new Date(value).toLocaleString('en-NG', {
  day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos',
}) : 'Unknown date';

const getDevicePage = async (params, signal) => {
  const res = await api.get('/super/security-devices', { params, signal });
  return res.data.data;
};

const statusLabel = record => {
  if (record.kind === 'fingerprint') return 'Linked account';
  if (record.kind === 'app') return record.active ? 'Registered' : 'Disabled';
  if (record.revoked_at) return 'Signed out';
  if (record.parked_at) return 'Parked';
  return record.active ? 'Active session' : 'Expired session';
};

function DeviceHistory({ deviceKey, refresh }) {
  const [page, setPage] = useState({ records: [], next_offset: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const load = useCallback(async (offset = 0, signal) => {
    setLoading(true);
    setError('');
    try {
      const result = await getDevicePage({ view: 'history', key: deviceKey, offset }, signal);
      if (!signal?.aborted) setPage(current => ({ ...result, records: offset ? [...current.records, ...result.records] : result.records }));
    } catch {
      if (!signal?.aborted) setError('Could not load this device’s history.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [deviceKey]);

  useEffect(() => {
    const controller = new AbortController();
    void load(0, controller.signal);
    return () => controller.abort();
  }, [load]);

  const act = async record => {
    const browser = record.kind === 'browser';
    if (!window.confirm(browser ? 'Sign out this browser session?' : 'Remove this app registration and stop its push alerts?')) return;
    setBusy(record.id);
    try {
      if (browser) {
        await api.delete(`/super/security-devices/sessions/${record.id}`);
      } else {
        await api.delete(`/super/security-devices/app-devices/${record.id}`);
      }
      toast.success(browser ? 'Browser session signed out.' : 'App registration removed.');
      await Promise.all([load(), refresh()]);
    } catch (error) {
      toast.error(error.response?.data?.message || 'The action could not be completed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3 border-t border-slate-200 px-4 py-4">
      <h3 className="text-sm font-semibold text-slate-900">Device history</h3>
      {error && <p role="alert" className="text-sm text-red-700">{error} <button type="button" className="underline" onClick={() => load()}>Retry</button></p>}
      {loading && <p role="status" className="text-sm text-slate-600">Loading history…</p>}
      {!loading && !error && !page.records.length && <p className="text-sm text-slate-600">No records found.</p>}
      {page.records.map(record => (
        <article key={record.kind + ':' + record.id} className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="break-words">{record.user_name || 'Unknown user'}</strong>
            <FeatureBadge tone={record.active ? 'success' : 'info'}>{statusLabel(record)}</FeatureBadge>
          </div>
          <p className="break-all text-slate-600">{record.email}</p>
          <p>{record.device_label}</p>
          <p>First seen {formatWhen(record.first_seen)}</p>
          <p>Last seen {formatWhen(record.last_seen)}</p>
          {record.revoked_at && <p>Signed out {formatWhen(record.revoked_at)}</p>}
          <p className="break-all">IP address <span className="font-mono">{record.ip_address || 'Not recorded'}</span></p>
          {((record.kind === 'browser' && record.active) || record.kind === 'app') && (
            <button type="button" className="btn btn-secondary mt-2" onClick={() => act(record)} disabled={busy !== null || loading}>
              {record.kind === 'browser' ? 'Sign out session' : 'Remove registration'}
            </button>
          )}
        </article>
      ))}
      {page.next_offset != null && <button type="button" className="btn btn-secondary" onClick={() => load(page.next_offset)} disabled={loading}>Load older records</button>}
    </div>
  );
}

export default function SecurityDevicesTab() {
  const [input, setInput] = useState('');
  const [page, setPage] = useState({ records: [], next_offset: null });
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async (term = '', offset = 0, signal) => {
    setLoading(true);
    setError('');
    try {
      const result = await getDevicePage({ view: 'devices', q: term.trim(), offset }, signal);
      if (!signal?.aborted) setPage(current => ({ ...result, term, records: offset ? [...current.records, ...result.records] : result.records }));
    } catch {
      if (!signal?.aborted) setError('Could not load security devices.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load('', 0, controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <FeatureSection title="Security Devices" description="Newest activity first. Open a device to review its records. Times use Nigeria time.">
      <p className="mb-4 flex items-start gap-2 text-sm text-slate-600"><FaShieldAlt className="mt-0.5 shrink-0" aria-hidden="true" /> IP addresses show network activity and can change.</p>
      <form className="mb-4 flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); setSelected(null); void load(input); }}>
        <input type="search" aria-label="Search security devices" placeholder="Name, email, IP, device or date" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" value={input} onChange={event => setInput(event.target.value)} maxLength={120} />
        <button type="submit" className="btn btn-primary inline-flex items-center gap-2" disabled={loading}><FaSearch aria-hidden="true" /> Search</button>
        <button type="button" className="btn btn-secondary" onClick={() => load(page.term)} disabled={loading}>Refresh</button>
      </form>
      {loading && <p role="status" className="mb-3 text-sm text-slate-600">Loading devices…</p>}
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {!loading && !error && !page.records.length && <FeatureEmpty title="No devices found" description="Try a different name, IP address or date." />}
      <div className="space-y-2">
        {page.records.map(record => (
          <div key={record.device_key} className="rounded-xl border border-slate-200">
            <button type="button" aria-expanded={selected === record.device_key} onClick={() => setSelected(current => current === record.device_key ? null : record.device_key)} className="flex w-full items-start justify-between gap-3 p-4 text-start">
              <span className="min-w-0 space-y-1">
                <span className="block break-words font-semibold text-slate-900">{record.device_label}</span>
                <span className="block break-words text-sm text-slate-600">{record.user_name} · {record.record_count} record(s)</span>
                <span className="block text-xs text-slate-600">{formatWhen(record.latest_activity)}</span>
              </span>
              <FaChevronDown className="mt-1 shrink-0 text-slate-600" aria-hidden="true" />
            </button>
            {selected === record.device_key && <DeviceHistory deviceKey={record.device_key} refresh={() => load(page.term)} />}
          </div>
        ))}
      </div>
      {page.next_offset != null && <button type="button" className="btn btn-secondary mt-4" onClick={() => load(page.term, page.next_offset)} disabled={loading}>Load more devices</button>}
    </FeatureSection>
  );
}
