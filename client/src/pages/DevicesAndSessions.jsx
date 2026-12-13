import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { FaDesktop, FaMobileAlt, FaShieldAlt, FaSignOutAlt, FaTrash } from 'react-icons/fa';
import api from '../services/api';
import Loader from '../components/common/Loader';
import {
  FeatureBadge,
  FeatureEmpty,
  FeaturePage,
  FeatureSection,
} from '../components/common/FeaturePage';

const formatWhen = value => {
  if (!value) return 'Not recorded';
  try {
    return new Date(value).toLocaleString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Not recorded';
  }
};

const errorMessage = (error, fallback) =>
  error.response?.data?.message || error.message || fallback;

const DevicesAndSessions = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get('/users/security/devices');
      setData(response.data?.data || null);
    } catch (error) {
      toast.error(errorMessage(error, 'Could not load your devices and sessions.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const signOutSession = async session => {
    if (!window.confirm(`Sign out ${session.device_label}? That browser will need to sign in again.`)) return;
    setBusy(session.id);
    try {
      await api.delete(`/users/security/sessions/${session.id}`);
      toast.success('Browser signed out.');
      await load();
    } catch (error) {
      toast.error(errorMessage(error, 'Could not sign out that browser.'));
    } finally {
      setBusy('');
    }
  };

  const removeDevice = async device => {
    if (!window.confirm(`Remove ${device.device_label}? It will stop receiving push notifications.`)) return;
    setBusy(`device:${device.id}`);
    try {
      await api.delete(`/users/security/devices/${device.id}`);
      toast.success('App device removed.');
      await load();
    } catch (error) {
      toast.error(errorMessage(error, 'Could not remove that app device.'));
    } finally {
      setBusy('');
    }
  };

  if (loading && !data) return <Loader />;

  const sessions = data?.sessions || [];
  const appDevices = data?.app_devices || [];
  const ipRetentionDays = data?.privacy?.ip_retention_days || 180;

  return (
    <FeaturePage
      eyebrow="Account security"
      title="Devices & sessions"
      description="See where your account is signed in, check the network address each device used, and sign out anything you do not recognise."
      backTo="/profile"
      backLabel="Back to profile"
    >
      <div className="flex items-start gap-3 rounded-2xl border border-primary-100 bg-primary-50/60 p-4 text-sm leading-6 text-primary-950 sm:p-5">
        <FaShieldAlt className="mt-0.5 shrink-0 text-primary-700" aria-hidden="true" />
        <p>
          IP addresses are approximate network addresses, not exact GPS locations. We remove IP and device details from old request logs after {ipRetentionDays} days.
          If you see a device you do not recognise, sign it out and change your password.
        </p>
      </div>

      <FeatureSection
        title="Browser sessions"
        description="Each row is a separate browser tab or browser profile that is currently signed in."
        actions={<FeatureBadge tone="info">{sessions.length} active</FeatureBadge>}
      >
        {sessions.length ? (
          <div className="space-y-3">
            {sessions.map(session => (
              <article key={session.id} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-primary-700 shadow-sm">
                    <FaDesktop aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-900">{session.device_label}</p>
                      {session.is_current && <FeatureBadge tone="success">This browser</FeatureBadge>}
                      {session.impersonation && <FeatureBadge tone="warning">Impersonation</FeatureBadge>}
                    </div>
                    <p className="mt-1 break-all text-sm text-slate-700">
                      IP: <span className="font-medium">{session.ip_address || 'Not recorded'}</span>
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      Last active {formatWhen(session.last_used_at)} · Signed in {formatWhen(session.created_at)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary w-full shrink-0 sm:w-auto"
                  onClick={() => signOutSession(session)}
                  disabled={session.is_current || busy === session.id}
                >
                  <FaSignOutAlt className="mr-2" aria-hidden="true" />
                  {session.is_current ? 'Current browser' : busy === session.id ? 'Signing out…' : 'Sign out'}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <FeatureEmpty
            title="No active browser sessions"
            description="Sign in on a browser and it will appear here with its last network address."
          />
        )}
      </FeatureSection>

      <FeatureSection
        title="App devices"
        description="Phones and tablets registered for push notifications. Removing a device stops its alerts until it registers again."
        actions={<FeatureBadge tone="info">{appDevices.length} registered</FeatureBadge>}
      >
        {appDevices.length ? (
          <div className="space-y-3">
            {appDevices.map(device => (
              <article key={device.id} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-primary-700 shadow-sm">
                    <FaMobileAlt aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-slate-900">{device.device_label}</p>
                    <p className="mt-1 break-all text-sm text-slate-700">
                      IP: <span className="font-medium">{device.ip_address || 'Not recorded yet'}</span>
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      Last seen {formatWhen(device.last_seen_at)} · Added {formatWhen(device.created_at)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary w-full shrink-0 sm:w-auto"
                  onClick={() => removeDevice(device)}
                  disabled={busy === `device:${device.id}`}
                >
                  <FaTrash className="mr-2" aria-hidden="true" />
                  {busy === `device:${device.id}` ? 'Removing…' : 'Remove device'}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <FeatureEmpty
            title="No app devices registered"
            description="Install the mobile app and allow notifications to see the device here."
          />
        )}
      </FeatureSection>
    </FeaturePage>
  );
};

export default DevicesAndSessions;
