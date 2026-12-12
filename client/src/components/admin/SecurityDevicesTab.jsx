import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { FaDesktop, FaFingerprint, FaMobileAlt, FaSearch, FaShieldAlt, FaSignOutAlt, FaSync, FaTrash } from 'react-icons/fa';
import api from '../../services/api';
import {
  FeatureBadge,
  FeatureEmpty,
  FeatureSection,
} from '../common/FeaturePage';

const formatWhen = value => {
  if (!value) return 'Never';
  try {
    return new Date(value).toLocaleString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Unknown';
  }
};

const sessionTone = session => {
  if (session.revoked_at) return 'danger';
  if (session.parked_at) return 'warning';
  return 'success';
};

const sessionStatus = session => {
  if (session.revoked_at) return 'Revoked';
  if (session.parked_at) return 'Parked';
  return 'Active';
};

const SecurityDevicesTab = () => {
  const [data, setData] = useState(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const load = useCallback(async term => {
    setLoading(true);
    try {
      const response = await api.get('/super/security-devices', {
        params: { q: String(term || '').trim(), limit: 100 },
      });
      setData(response.data?.data || null);
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not load security devices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load('');
  }, [load]);

  const revokeSession = async session => {
    if (!window.confirm(`Sign out ${session.user_name || 'this user'} from ${session.device_label}? That browser will need to sign in again.`)) return;
    setBusyKey(`session:${session.id}`);
    try {
      await api.delete(`/super/security-devices/sessions/${session.id}`);
      toast.success('Browser session signed out.');
      await load(query);
    } catch (requestError) {
      toast.error(requestError.response?.data?.message || 'Could not sign out that browser session.');
    } finally {
      setBusyKey('');
    }
  };

  const removeAppDevice = async device => {
    if (!window.confirm(`Remove ${device.user_name || 'this user'}'s ${device.device_label}? It will stop receiving push notifications until it registers again.`)) return;
    setBusyKey(`device:${device.id}`);
    try {
      await api.delete(`/super/security-devices/app-devices/${device.id}`);
      toast.success('App device removed.');
      await load(query);
    } catch (requestError) {
      toast.error(requestError.response?.data?.message || 'Could not remove that app device.');
    } finally {
      setBusyKey('');
    }
  };

  const sessions = data?.sessions || [];
  const appDevices = data?.app_devices || [];
  const deviceLinks = data?.device_links || [];

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-2xl border border-primary-100 bg-primary-50/60 p-4 text-sm leading-6 text-primary-950">
        <FaShieldAlt className="mt-0.5 shrink-0 text-primary-700" aria-hidden="true" />
        <p>
          This is the restricted network view. IP addresses are approximate network addresses, not GPS locations.
          Device fingerprints show which accounts a device has accessed and should be reviewed with the fraud queue when one fingerprint spans many accounts.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Browser sessions</p>
          <p className="mt-1 text-2xl font-bold text-slate-950">{sessions.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">App devices</p>
          <p className="mt-1 text-2xl font-bold text-slate-950">{appDevices.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Device fingerprints</p>
          <p className="mt-1 text-2xl font-bold text-slate-950">{deviceLinks.length}</p>
        </div>
      </div>

      <form
        className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row"
        onSubmit={event => {
          event.preventDefault();
          load(query);
        }}
      >
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search by name, email, IP or device</span>
          <FaSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search by name, email, IP or device ID"
            className="input w-full pl-9"
          />
        </label>
        <button type="submit" className="btn btn-primary sm:w-32" disabled={loading}>
          {loading ? 'Loading…' : 'Search'}
        </button>
        <button
          type="button"
          className="btn btn-secondary sm:w-32"
          onClick={() => load(query)}
          disabled={loading}
        >
          <FaSync className="mr-2" aria-hidden="true" />
          Refresh
        </button>
      </form>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      <FeatureSection
        title="Browser sessions"
        description="Signed-in browser tabs, including revoked sessions kept for accountability. Super Admin can sign out an active browser here."
        actions={<FeatureBadge tone="info">{sessions.length} rows</FeatureBadge>}
      >
        {sessions.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-2 py-2 font-semibold">User</th>
                  <th className="px-2 py-2 font-semibold">Device</th>
                  <th className="px-2 py-2 font-semibold">IP address</th>
                  <th className="px-2 py-2 font-semibold">Last active</th>
                  <th className="px-2 py-2 font-semibold">Status</th>
                  <th className="px-2 py-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map(session => (
                  <tr key={session.id} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-2 py-3">
                      <p className="font-medium text-slate-900">{session.user_name || 'Unknown user'}</p>
                      <p className="break-all text-xs text-slate-500">{session.email || `User ${session.user_id}`}</p>
                    </td>
                    <td className="px-2 py-3">
                      <span className="flex items-center gap-2 text-slate-800">
                        <FaDesktop className="shrink-0 text-slate-400" aria-hidden="true" />
                        {session.device_label}
                      </span>
                      {session.revocation_reason && (
                        <p className="mt-1 text-xs text-slate-500">{String(session.revocation_reason).replace(/_/g, ' ')}</p>
                      )}
                    </td>
                    <td className="px-2 py-3 font-mono text-xs text-slate-700">{session.ip_address || 'Not recorded'}</td>
                    <td className="px-2 py-3 text-xs text-slate-600">{formatWhen(session.last_used_at)}</td>
                    <td className="px-2 py-3">
                      <FeatureBadge tone={sessionTone(session)}>{sessionStatus(session)}</FeatureBadge>
                    </td>
                    <td className="px-2 py-3">
                      {session.active ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={() => revokeSession(session)}
                          disabled={busyKey === `session:${session.id}` || loading}
                        >
                          <FaSignOutAlt aria-hidden="true" />
                          {busyKey === `session:${session.id}` ? 'Signing out…' : 'Sign out'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">No action</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <FeatureEmpty title="No browser sessions found" description="Try a different name, email or IP address." />
        )}
      </FeatureSection>

      <FeatureSection
        title="App devices"
        description="Push-notification registrations with the last network address each device used at registration. Super Admin can remove a device to stop its alerts."
        actions={<FeatureBadge tone="info">{appDevices.length} rows</FeatureBadge>}
      >
        {appDevices.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-2 py-2 font-semibold">User</th>
                  <th className="px-2 py-2 font-semibold">Device</th>
                  <th className="px-2 py-2 font-semibold">IP address</th>
                  <th className="px-2 py-2 font-semibold">Last seen</th>
                  <th className="px-2 py-2 font-semibold">Alerts</th>
                  <th className="px-2 py-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {appDevices.map(device => (
                  <tr key={device.id} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-2 py-3">
                      <p className="font-medium text-slate-900">{device.user_name || 'Unknown user'}</p>
                      <p className="break-all text-xs text-slate-500">{device.email || `User ${device.user_id}`}</p>
                    </td>
                    <td className="px-2 py-3">
                      <span className="flex items-center gap-2 text-slate-800">
                        <FaMobileAlt className="shrink-0 text-slate-400" aria-hidden="true" />
                        {device.device_label}
                      </span>
                    </td>
                    <td className="px-2 py-3 font-mono text-xs text-slate-700">{device.ip_address || 'Not recorded'}</td>
                    <td className="px-2 py-3 text-xs text-slate-600">{formatWhen(device.last_seen_at)}</td>
                    <td className="px-2 py-3">
                      <FeatureBadge tone={device.enabled ? 'success' : 'danger'}>
                        {device.enabled ? 'Enabled' : 'Disabled'}
                      </FeatureBadge>
                    </td>
                    <td className="px-2 py-3">
                      <button
                        type="button"
                        className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => removeAppDevice(device)}
                        disabled={busyKey === `device:${device.id}` || loading}
                      >
                        <FaTrash aria-hidden="true" />
                        {busyKey === `device:${device.id}` ? 'Removing…' : 'Remove'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <FeatureEmpty title="No app devices found" description="Try a different name, email or device ID." />
        )}
      </FeatureSection>

      <FeatureSection
        title="Device fingerprints"
        description="Hashed fingerprints that have accessed accounts. A fingerprint appearing for more than one account is a fraud-review signal."
        actions={<FeatureBadge tone="info">{deviceLinks.length} rows</FeatureBadge>}
      >
        {deviceLinks.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-2 py-2 font-semibold">User</th>
                  <th className="px-2 py-2 font-semibold">Fingerprint</th>
                  <th className="px-2 py-2 font-semibold">First seen</th>
                  <th className="px-2 py-2 font-semibold">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {deviceLinks.map(link => (
                  <tr key={link.id} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-2 py-3">
                      <p className="font-medium text-slate-900">{link.user_name || 'Unknown user'}</p>
                      <p className="break-all text-xs text-slate-500">{link.email || `User ${link.user_id}`}</p>
                    </td>
                    <td className="px-2 py-3">
                      <span className="flex items-center gap-2 font-mono text-xs text-slate-700" title={link.device_fingerprint}>
                        <FaFingerprint className="shrink-0 text-slate-400" aria-hidden="true" />
                        {String(link.device_fingerprint || '').slice(0, 18)}…
                      </span>
                    </td>
                    <td className="px-2 py-3 text-xs text-slate-600">{formatWhen(link.first_seen)}</td>
                    <td className="px-2 py-3 text-xs text-slate-600">{formatWhen(link.last_seen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <FeatureEmpty title="No shared fingerprints found" description="Try a different name, email or fingerprint." />
        )}
      </FeatureSection>
    </div>
  );
};

export default SecurityDevicesTab;
