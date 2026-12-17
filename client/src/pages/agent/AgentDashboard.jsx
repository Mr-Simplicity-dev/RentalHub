import DashboardKit from '../../components/common/DashboardKit';
import DashboardShell, { monthlySeries } from '../../components/common/DashboardShell';
import '../StaffWorkspace.css';
import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { FaBuilding, FaClipboardList, FaEnvelope, FaExchangeAlt, FaHome, FaIdCard, FaMoneyBillWave, FaPlusCircle, FaQuestionCircle, FaShieldAlt, FaTachometerAlt, FaUserCircle, FaWallet } from "react-icons/fa";
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useTranslation } from 'react-i18next';
import Loader from '../../components/common/Loader';
import MyStaffIdentityPanel from '../../components/staff/MyStaffIdentityPanel';
import { useAuth } from '../../hooks/useAuth';

const PermissionBadge = ({ enabled, label }) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
      enabled
        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
        : 'bg-gray-50 text-gray-400 ring-1 ring-gray-200'
    }`}
  >
    <span className={`h-1.5 w-1.5 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-gray-300'}`} />
    {label}
  </span>
);



const AgentOverview = () => {
  const { t } = useTranslation();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [migrationRequests, setMigrationRequests] = useState([]);
  const [migrationLoading, setMigrationLoading] = useState(false);
  const [migrationForm, setMigrationForm] = useState({ to_state: '', reason: '' });
  const [earnings, setEarnings] = useState(null);
  const [commissions, setCommissions] = useState([]);

  const STATES = [
    'Abia','Adamawa','Akwa Ibom','Anambra','Bauchi','Bayelsa','Benue','Borno','Cross River','Delta',
    'Ebonyi','Edo','Ekiti','Enugu','FCT','Gombe','Imo','Jigawa','Kaduna','Kano','Katsina','Kebbi',
    'Kogi','Kwara','Lagos','Nasarawa','Niger','Ogun','Ondo','Osun','Oyo','Plateau','Rivers','Sokoto',
    'Taraba','Yobe','Zamfara'
  ];

  useEffect(() => {
    const loadProfile = async () => {
      setLoading(true);
      try {
        const [res, migrationRes] = await Promise.all([
          api.get('/auth/me'),
          api.get('/state-migrations/my').catch(() => ({ data: { data: [] } })),
        ]);
        if (res.data?.success) {
          setProfile(res.data.data);
          setMigrationRequests(migrationRes.data?.data || []);
          const agentId = res.data.data?.id;
          if (agentId) {
            const [earningsRes, historyRes] = await Promise.all([
              api.get(`/commissions/agents/${agentId}/earnings`).catch(() => null),
              api.get(`/commissions/agents/${agentId}/history?limit=100`).catch(() => null),
            ]);
            if (earningsRes?.data?.success) setEarnings(earningsRes.data.data?.[0] || {});
            if (historyRes?.data?.success) setCommissions(Array.isArray(historyRes.data.data) ? historyRes.data.data : []);
          }
        } else {
          toast.error(t('agent_dashboard.failed_load'));
        }
      } catch (error) {
        console.error('Failed to load agent dashboard:', error);
        toast.error(error.response?.data?.message || t('agent_dashboard.failed_load'));
      } finally {
        setLoading(false);
      }
    };

    loadProfile();
  }, [t]);

  const submitMigrationRequest = async () => {
    if (!migrationForm.to_state || !migrationForm.reason.trim()) {
      toast.error(t('agent_dashboard.select_state_reason'));
      return;
    }

    try {
      setMigrationLoading(true);
      const res = await api.post('/state-migrations/request', {
        to_state: migrationForm.to_state,
        reason: migrationForm.reason,
      });

      toast.success(res.data?.message || t('agent_dashboard.migration_submitted'));
      setMigrationForm({ to_state: '', reason: '' });
      const myRes = await api.get('/state-migrations/my');
      setMigrationRequests(myRes.data?.data || []);
    } catch (error) {
      toast.error(error.response?.data?.message || t('agent_dashboard.migration_failed'));
    } finally {
      setMigrationLoading(false);
    }
  };

  if (loading) return <Loader />;

  const assignment = profile?.agent_assignment;

  const naira = (v) => `₦${Number(v || 0).toLocaleString('en-NG')}`;
  const statCards = [
    { label: t('agent_dashboard.assigned_state'), value: profile?.assigned_state || t('agent_dashboard.not_configured'), detail: 'Your coverage area', to: '/my-properties' },
    { label: t('agent_dashboard.landlord'), value: assignment?.landlord_name || '—', detail: 'Assigned landlord', scrollTo: 'agent-assigned-landlord' },
    { label: t('agent_dashboard.assignment_status'), value: assignment?.status || t('agent_dashboard.active'), detail: 'Assignment', scrollTo: 'agent-permissions' },
    { label: t('agent_dashboard.migration_requests'), value: migrationRequests.length, detail: 'State migration requests', scrollTo: 'agent-state-migration' },
    { label: 'Total earned', value: naira(earnings?.total_earned), detail: 'Commission earnings', to: '/agent/dashboard/earnings' },
    { label: 'Total paid', value: naira(earnings?.total_paid), detail: 'Paid out to you', to: '/agent/dashboard/earnings' },
    { label: 'Pending payout', value: naira(earnings?.total_pending), detail: 'Awaiting payout', to: '/agent/dashboard/withdrawals' },
    { label: 'Transactions', value: Number(earnings?.transaction_count || 0), detail: 'Commission transactions', to: '/agent/dashboard/earnings' },
    { label: 'Properties', value: 0, detail: profile?.assigned_state ? `In ${profile.assigned_state}` : 'Your listings', to: '/my-properties' },
    { label: 'Add Property', value: 0, detail: 'List a new property', to: '/add-property' },
    { label: 'Earnings', value: commissions.length, detail: 'Commissions earned', to: '/agent/dashboard/earnings' },
    { label: 'Withdrawals', value: 0, detail: 'Withdraw your commission earnings', to: '/agent/dashboard/withdrawals' },
    { label: 'Inspections', value: 0, detail: 'Property inspections assigned to you', to: '/property-protection?view=assigned' },
    { label: 'Messages', value: 0, detail: 'Chats and enquiries', to: '/agent/dashboard/messages' },
    { label: 'Staff Identity', value: 0, detail: 'Your verified staff identity card', to: '/agent/dashboard/my-staff-identity' },
    { label: 'Profile', value: 0, detail: 'Your account', to: '/agent/dashboard/profile' },
  ];

  return (
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
<DashboardKit
          title={profile?.full_name ? `Good day, ${String(profile.full_name).trim().split(/\s+/)[0]}` : 'Agent Workspace'}
          subtitle="Manage your assigned properties, inspections and commission earnings."
          scope={[profile?.full_name, profile?.assigned_state].filter(Boolean).join(' • ')}
          heroStats={[
            { label: 'Earned', value: naira(earnings?.total_earned), detail: 'commission earnings' },
            { label: 'Pending', value: naira(earnings?.total_pending), detail: 'awaiting payout' },
            { label: 'Migrations', value: migrationRequests.length, detail: 'state migration requests' },
          ]}
          statCards={statCards}
          chart={{ title: 'Commission earnings', currency: true, data: monthlySeries(commissions, (c) => c.created_at, (c) => c.amount), formatValue: (v) => naira(v) }}
          activity={{
            title: 'Recent Activity',
            viewAll: { label: 'View all', to: '/agent/dashboard/earnings' },
            items: [
              ...commissions.slice(0, 4).map((c) => ({ type: 'payment', title: c.description || c.transaction_type || 'Commission', detail: naira(c.amount), date: c.created_at })),
              ...migrationRequests.slice(0, 4).map((r) => ({ type: 'verification', title: `State migration ${r.from_state || ''} → ${r.to_state || ''}`.trim(), detail: r.status, date: r.created_at || r.requested_at })),
            ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 4),
          }}
          actions={[{ label: 'Properties', detail: profile?.assigned_state ? `In ${profile.assigned_state}` : 'Your listings', to: '/my-properties' }, { label: 'Add Property', detail: 'List a new property', to: '/add-property' }, { label: 'Earnings', detail: 'Commissions earned', to: '/agent/dashboard/earnings' }, { label: 'Messages', detail: 'Chats and enquiries', to: '/agent/dashboard/messages' }]}
          alert={assignment ? undefined : { title: t('agent_dashboard.no_assignment_title'), body: t('agent_dashboard.no_assignment_desc'), to: '/support' }}
        />
        {!assignment ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-800">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-amber-100 p-2">
                <FaBuilding className="text-lg text-amber-600" />
              </div>
              <div>
                <h2 className="text-lg font-semibold">{t('agent_dashboard.no_assignment_title')}</h2>
                <p className="mt-1 text-sm text-amber-700">
                  {t('agent_dashboard.no_assignment_desc')}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <>

            <div id="agent-state-migration" className="agent-commissions-section rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold text-gray-900">{t('agent_dashboard.state_migration_title')}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-gray-500">
                    {t('agent_dashboard.current_state')} <span className="font-semibold text-gray-800">{profile?.assigned_state || t('agent_dashboard.not_configured')}</span>
                    <br />{t('agent_dashboard.state_locked')}
                  </p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
                <select
                  value={migrationForm.to_state}
                  onChange={(e) => setMigrationForm((prev) => ({ ...prev, to_state: e.target.value }))}
                  className="input"
                >
                  <option value="">{t('agent_dashboard.select_target_state')}</option>
                  {STATES.map((state) => (
                    <option key={state} value={state}>{state}</option>
                  ))}
                </select>
                <input
                  value={migrationForm.reason}
                  onChange={(e) => setMigrationForm((prev) => ({ ...prev, reason: e.target.value }))}
                  className="input md:col-span-2"
                  placeholder={t('agent_dashboard.reason_placeholder')}
                />
              </div>

              <div className="mt-4 flex items-center gap-3">
                <button type="button" className="btn btn-primary" onClick={submitMigrationRequest} disabled={migrationLoading}>
                  {migrationLoading ? t('agent_dashboard.submitting') : t('agent_dashboard.apply_migration')}
                </button>
                {migrationRequests.length > 0 && (
                  <span className="text-xs text-gray-400">{t('agent_dashboard.requests_submitted', { count: migrationRequests.length })}</span>
                )}
              </div>

              {migrationRequests.length > 0 && (
                <div className="mt-5 space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('agent_dashboard.recent_requests')}</p>
                  <div className="space-y-2">
                    {migrationRequests.slice(0, 5).map((request) => (
                      <div key={request.id} className="flex items-center justify-between rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
                        <div className="flex items-center gap-3">
                          <FaExchangeAlt className="text-sm text-blue-500" />
                          <div>
                            <p className="text-sm font-medium text-gray-800">
                              {request.from_state} <span className="text-gray-400">→</span> {request.to_state}
                            </p>
                            <p className="text-xs text-gray-500">{request.reason}</p>
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${
                            request.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-700'
                              : request.status === 'rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {request.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <div id="agent-assigned-landlord" className="agent-bookings-section rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600">
                      <FaBuilding className="text-lg" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900">{t('agent_dashboard.assigned_landlord')}</h2>
                      <p className="text-sm text-gray-500">{t('agent_dashboard.supporting_landlord')}</p>
                    </div>
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('agent_dashboard.landlord')}</p>
                      <p className="mt-1 font-semibold text-gray-900">{assignment.landlord_name}</p>
                    </div>
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('agent_dashboard.status')}</p>
                      <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        assignment.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'
                      }`}>
                        {assignment.status || 'active'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

            </div>

            <div id="agent-permissions" className="agent-permissions-section rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600">
                  <FaShieldAlt className="text-lg" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">{t('agent_dashboard.delegated_responsibilities')}</h2>
                  <p className="text-sm text-gray-500">{t('agent_dashboard.permissions_note')}</p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                <PermissionBadge enabled={assignment.can_manage_properties} label={t('agent_dashboard.perm_manage_properties')} />
                <PermissionBadge enabled={assignment.can_manage_damage_reports} label={t('agent_dashboard.perm_maintenance')} />
                <PermissionBadge enabled={assignment.can_manage_disputes} label={t('agent_dashboard.perm_disputes')} />
                <PermissionBadge enabled={assignment.can_manage_legal} label={t('agent_dashboard.perm_legal')} />
                <PermissionBadge enabled={assignment.can_manage_finances} label={t('agent_dashboard.perm_finances')} />
              </div>

              <p className="mt-4 text-sm leading-relaxed text-gray-500">
                {t('agent_dashboard.permissions_footer')}
              </p>
            </div>

            <div className="space-y-2">
              <MyStaffIdentityPanel compact />
              <div className="text-right">
                <Link to="/agent/dashboard/my-staff-identity" className="text-xs font-semibold text-primary-700 underline underline-offset-4 hover:text-primary-900">
                  Open Full My Staff Identity &amp; Verification History
                </Link>
              </div>
            </div>
          </>
        )}
      </div>
  );
};

const AGENT_NAV = [
  { to: '/agent/dashboard', label: 'Overview', icon: FaTachometerAlt, end: true, dataTourId: 'sidebar-dashboard' },
  { to: '/my-properties', label: 'Properties', icon: FaHome, dataTourId: 'sidebar-properties' },
  { to: '/add-property', label: 'Add Property', icon: FaPlusCircle, dataTourId: 'sidebar-add-property' },
  { to: '/agent/dashboard/earnings', label: 'Earnings', icon: FaWallet, dataTourId: 'sidebar-earnings' },
  { to: '/agent/dashboard/withdrawals', label: 'Withdrawals', icon: FaMoneyBillWave, dataTourId: 'sidebar-withdrawals' },
  { to: '/property-protection?view=assigned', label: 'Inspections', icon: FaClipboardList, dataTourId: 'sidebar-inspections' },
  { to: '/agent/dashboard/messages', label: 'Messages', icon: FaEnvelope, dataTourId: 'sidebar-messages' },
  { to: '/agent/dashboard/my-staff-identity', label: 'Staff Identity', icon: FaIdCard, dataTourId: 'sidebar-staff-identity' },
  { to: '/agent/dashboard/profile', label: 'Profile', icon: FaUserCircle, dataTourId: 'sidebar-profile' },
  { to: '/support', label: 'Help and support', icon: FaQuestionCircle, dataTourId: 'sidebar-help' },
];

const AgentDashboard = () => {
  const location = useLocation();
  const { user } = useAuth();
  const isOverview = location.pathname === '/agent/dashboard';
  return (
    <DashboardShell
      roleLabel="Agent"
      panelTitle="Agent Workspace"
      scopeLabel={user?.assigned_state || undefined}
      homePath="/agent/dashboard"
      navItems={AGENT_NAV}
      helpPath="/support"
      profilePath="/agent/dashboard/profile"
      identityPath="/agent/dashboard/my-staff-identity"
    >
      {isOverview ? <AgentOverview /> : <Outlet />}
    </DashboardShell>
  );
};

export default AgentDashboard;
