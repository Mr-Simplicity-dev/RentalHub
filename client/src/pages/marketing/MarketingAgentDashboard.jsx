import DashboardKit from '../../components/common/DashboardKit';
import DashboardShell, { monthlySeries } from '../../components/common/DashboardShell';
import '../StaffWorkspace.css';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { FaCheck, FaClipboardCheck, FaCopy, FaEnvelope, FaHome, FaIdCard, FaQuestionCircle, FaShareAlt, FaTachometerAlt, FaTimes, FaUserCircle } from "react-icons/fa";
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import MyStaffIdentityPanel from '../../components/staff/MyStaffIdentityPanel';

const formatNaira = (amount) => {
  const numeric = Number(amount || 0);
  return `₦${numeric.toLocaleString('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
};

const formatDate = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const MarketingAgentDashboard = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isOverviewPage = !location.pathname.startsWith('/marketing-agent/dashboard/');

  const [data, setData] = useState(null);
  const [invite, setInvite] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Copy feedback
  const [copiedField, setCopiedField] = useState('');

  const [messagesUnread, setMessagesUnread] = useState(0);

  // Respondent search filter
  const [respondentQuery, setRespondentQuery] = useState('');
  const [respondentStatus, setRespondentStatus] = useState('all');

  // Commission withdrawal modal
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');
  const [withdrawForm, setWithdrawForm] = useState({
    amount: '',
    bank_name: '',
    account_number: '',
    account_name: '',
  });

  const loadUnreadMessages = useCallback(async () => {
    try {
      const res = await api.get('/messages/unread/count');
      setMessagesUnread(Number(res.data?.data?.unread_count ?? res.data?.data?.count ?? 0));
    } catch {}
  }, []);

  const loadDashboard = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const [overviewRes, inviteRes] = await Promise.allSettled([
        api.get('/survey/marketing-agent/overview'),
        api.get('/survey/marketing-agent/invite'),
      ]);

      if (overviewRes.status === 'fulfilled') {
        setData(overviewRes.value?.data?.data || null);
      } else {
        setError(
          overviewRes.reason?.response?.data?.message || 'Failed to load marketing dashboard overview'
        );
      }

      if (inviteRes.status === 'fulfilled') {
        setInvite(inviteRes.value?.data?.data || null);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
    loadUnreadMessages();
  }, [loadDashboard, loadUnreadMessages]);

  const handleCopy = async (value, field) => {
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      }
      setCopiedField(field);
      toast.success(field === 'link' ? 'Invite link copied!' : 'Referral code copied!');
      setTimeout(() => setCopiedField(''), 2000);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const handleShareInvite = async () => {
    if (!invite?.invite_url) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Join Amana RentalHub Nigeria',
          text: `Register on Amana RentalHub with my agent referral code ${invite.referral_code || ''}`,
          url: invite.invite_url,
        });
        return;
      } catch {
        // user cancelled share sheet — fallback not needed
        return;
      }
    }
    handleCopy(invite.invite_url, 'link');
  };

  const stats = data?.stats || { captured: 0, in_progress: 0, with_email: 0, with_phone: 0 };
  const commissions = data?.commissions || {
    total_earned: 0,
    qualified_count: 0,
    reversed_count: 0,
    wallet_balance: 0,
    commissions: [],
  };

  const filteredResponses = useMemo(() => {
    const rows = Array.isArray(data?.responses) ? data.responses : [];
    const q = respondentQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (respondentStatus === 'completed' && !r.completed_at) return false;
      if (respondentStatus === 'draft' && r.completed_at) return false;
      if (!q) return true;
      return (
        String(r.respondent_name || '').toLowerCase().includes(q) ||
        String(r.respondent_code || '').toLowerCase().includes(q) ||
        String(r.respondent_phone || '').toLowerCase().includes(q) ||
        String(r.agent_lga || '').toLowerCase().includes(q)
      );
    });
  }, [data?.responses, respondentQuery, respondentStatus]);

  const handleWithdrawSubmit = async (event) => {
    event.preventDefault();
    setWithdrawError('');
    const numericAmount = Number(withdrawForm.amount);
    const available = Number(commissions.wallet_balance || 0);

    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      setWithdrawError('Enter a valid withdrawal amount greater than ₦0.');
      return;
    }
    if (numericAmount > available) {
      setWithdrawError(`Amount exceeds your available wallet balance (${formatNaira(available)}).`);
      return;
    }
    if (!withdrawForm.bank_name.trim()) {
      setWithdrawError('Please enter your bank name.');
      return;
    }
    if (!/^\d{10}$/.test(withdrawForm.account_number.trim())) {
      setWithdrawError('Account number must be exactly 10 digits.');
      return;
    }
    if (!withdrawForm.account_name.trim()) {
      setWithdrawError('Please enter the bank account name.');
      return;
    }

    setWithdrawSubmitting(true);
    try {
      await api.post('/payments/wallet/withdraw', {
        amount: numericAmount,
        bank_name: withdrawForm.bank_name.trim(),
        account_number: withdrawForm.account_number.trim(),
        account_name: withdrawForm.account_name.trim(),
      });
      toast.success('Withdrawal request submitted successfully!');
      setWithdrawOpen(false);
      setWithdrawForm({ amount: '', bank_name: '', account_number: '', account_name: '' });
      loadDashboard(true);
    } catch (err) {
      setWithdrawError(
        err?.response?.data?.message || 'Unable to submit withdrawal request right now.'
      );
    } finally {
      setWithdrawSubmitting(false);
    }
  };


  // Card detail rows: clicking a card opens these filtered records in a
  // modal (DashboardKit), it does not scroll to the tables below.
  const responseRow = (r) => ({
    id: r.id,
    title: r.respondent_name || r.respondent_code || 'Respondent',
    subtitle: [r.respondent_code, r.respondent_email, r.respondent_phone, r.agent_lga].filter(Boolean).join(' · '),
    meta: formatDate(r.completed_at || r.created_at),
    badge: r.completed_at ? 'Completed' : 'Draft',
  });
  const commissionRow = (c) => ({
    id: c.id,
    title: c.new_user_name || 'Commission',
    subtitle: [c.account_type, String(c.stage || '').replace(/_/g, ' ')].filter(Boolean).join(' · '),
    meta: formatNaira(c.amount),
    badge: c.status || 'pending',
  });
  const responses = data?.responses || [];
  const commissionRecords = commissions.commissions || [];
  const detailRows = {
    captured: responses.filter((r) => r.completed_at).map(responseRow),
    inProgress: responses.filter((r) => !r.completed_at).map(responseRow),
    withEmail: responses.filter((r) => r.respondent_email).map(responseRow),
    withPhone: responses.filter((r) => r.respondent_phone).map(responseRow),
    respondents: responses.map(responseRow),
    commissions: commissionRecords.map(commissionRow),
    qualified: commissionRecords.filter((c) => c.status === 'qualified').map(commissionRow),
    reversed: commissionRecords.filter((c) => c.status === 'reversed').map(commissionRow),
  };

  const territoryLabel = [user?.assigned_lga, user?.assigned_state].filter(Boolean).join(', ');

  const navItems = [
    { to: '/marketing-agent/dashboard', label: 'Overview', icon: FaTachometerAlt, end: true, dataTourId: 'sidebar-dashboard' },
    { to: '/survey?agent=1', label: 'Survey', icon: FaClipboardCheck, dataTourId: 'sidebar-survey' },
    { to: '/properties', label: 'Property Market', icon: FaHome, dataTourId: 'sidebar-properties' },
    { to: '/marketing-agent/dashboard/messages', label: 'Messages', icon: FaEnvelope, dataTourId: 'sidebar-messages' },
    { to: '/marketing-agent/dashboard/my-staff-identity', label: 'Staff Identity', icon: FaIdCard, dataTourId: 'sidebar-staff-identity' },
    { to: '/marketing-agent/dashboard/verification-status', label: 'Verification Status', icon: FaCheck, dataTourId: 'sidebar-verification' },
    { to: '/marketing-agent/dashboard/profile', label: 'Profile', icon: FaUserCircle, dataTourId: 'sidebar-profile' },
    { to: '/support', label: 'Help and support', icon: FaQuestionCircle, dataTourId: 'sidebar-help' },
  ];

  return (
    <DashboardShell
      roleLabel="Marketing Agent"
      panelTitle="Marketing Agent Workspace"
      scopeLabel={territoryLabel || undefined}
      homePath="/marketing-agent/dashboard"
      navItems={navItems}
      helpPath="/support"
      profilePath="/marketing-agent/dashboard/profile"
      identityPath="/marketing-agent/dashboard/my-staff-identity"
      testIdPrefix="marketing"
    >
      {!isOverviewPage ? (
        <Outlet />
      ) : (
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
<DashboardKit
          title={user?.full_name ? `Good day, ${String(user.full_name).trim().split(/\s+/)[0]}` : 'Marketing Agent'}
          subtitle="Capture field surveys, grow your commissions and track your referrals."
          scope={territoryLabel || ''}
          heroStats={[
            { label: 'Captured', value: stats.captured || 0, detail: 'surveys captured' },
            { label: 'In progress', value: stats.in_progress || 0, detail: 'surveys in progress' },
            { label: 'Qualified', value: commissions.qualified_count || 0, detail: 'qualified commissions' },
          ]}
          statCards={[
            { label: t('marketing_agent.captured', 'Captured'), value: stats.captured || 0, detail: 'Surveys captured', scrollTo: 'marketing-responses', details: { title: 'Captured surveys', empty: 'No surveys captured yet.', rows: detailRows.captured } },
            { label: t('marketing_agent.in_progress', 'In progress'), value: stats.in_progress || 0, detail: 'Surveys in progress', scrollTo: 'marketing-responses', details: { title: 'Surveys in progress', empty: 'No surveys in progress.', rows: detailRows.inProgress } },
            { label: t('marketing_agent.with_email', 'With email'), value: stats.with_email || 0, detail: 'Respondents with email', scrollTo: 'marketing-responses', details: { title: 'Respondents with email', empty: 'No respondents with email yet.', rows: detailRows.withEmail } },
            { label: t('marketing_agent.with_phone', 'With phone'), value: stats.with_phone || 0, detail: 'Respondents with phone', scrollTo: 'marketing-responses', details: { title: 'Respondents with phone', empty: 'No respondents with phone yet.', rows: detailRows.withPhone } },
            { label: 'Total earned', value: formatNaira(commissions.total_earned), detail: 'Commission earnings', scrollTo: 'marketing-commissions', details: { title: 'Total earned', empty: 'No commission earnings yet.', rows: detailRows.commissions } },
            { label: 'Qualified commissions', value: commissions.qualified_count || 0, detail: 'Qualified records', scrollTo: 'marketing-commissions', details: { title: 'Qualified commissions', empty: 'No qualified commissions yet.', rows: detailRows.qualified } },
            { label: 'Reversed commissions', value: commissions.reversed_count || 0, detail: 'Reversed records', scrollTo: 'marketing-commissions', details: { title: 'Reversed commissions', empty: 'No reversed commissions.', rows: detailRows.reversed } },
            { label: 'Commission records', value: (commissions.commissions || []).length, detail: 'Commission history', scrollTo: 'marketing-commissions', details: { title: 'Commission records', empty: 'No commission records yet.', rows: detailRows.commissions } },
            { label: 'Respondents', value: (data?.responses || []).length, detail: 'Captured respondents', scrollTo: 'marketing-responses', details: { title: 'Respondents', empty: 'No respondents yet.', rows: detailRows.respondents } },
            ...(data?.by_lga || []).map((row) => ({ label: row.lga || 'LGA', value: row.count || 0, detail: 'Responses by LGA', scrollTo: 'marketing-responses', details: { title: `${row.lga || 'LGA'} respondents`, empty: 'No respondents in this LGA yet.', rows: responses.filter((r) => r.agent_lga === row.lga).map(responseRow) } })),
            { label: 'Survey', value: stats.captured || 0, detail: 'Conduct a field survey', onClick: () => navigate('/survey?agent=1') },
            { label: 'Properties', value: 0, detail: 'Browse listings', to: '/properties' },
            { label: 'Messages', value: messagesUnread, detail: 'Chats and enquiries', to: '/marketing-agent/dashboard/messages' },
            { label: 'Staff Identity', value: 0, detail: 'Your verified staff identity card', to: '/marketing-agent/dashboard/my-staff-identity' },
            { label: 'Verification Status', value: 0, detail: 'Your verification status', to: '/marketing-agent/dashboard/verification-status' },
            { label: 'Profile', value: 0, detail: territoryLabel || 'Your account', to: '/marketing-agent/dashboard/profile' },
            { label: 'Refresh', value: 0, detail: refreshing ? 'Refreshing…' : 'Reload surveys and commissions', onClick: () => loadDashboard(true) },
          ]}
          chart={{ title: 'Surveys captured', data: monthlySeries(data?.responses || [], (r) => r.completed_at || r.created_at) }}
          activity={{
            title: 'Recent Activity',
            viewAll: { label: 'View all', scrollTo: 'marketing-responses' },
            items: [
              ...(data?.responses || []).slice(0, 4).map((r) => ({ type: 'application', title: r.respondent_name || r.respondent_code || 'Survey captured', detail: r.agent_lga, date: r.completed_at || r.created_at })),
              ...(commissions.commissions || []).slice(0, 4).map((c) => ({ type: 'payment', title: c.new_user_name || 'Commission', detail: formatNaira(c.amount), date: c.qualified_at || c.created_at })),
            ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 4),
          }}
          actions={[{ label: 'Survey', detail: stats.captured ? `${stats.captured} captured` : 'Field survey', badge: stats.in_progress || undefined, onClick: () => navigate('/survey?agent=1') }, { label: 'Properties', detail: 'Browse listings', to: '/properties' }, { label: 'Messages', detail: messagesUnread ? `${messagesUnread} unread` : 'Chats and enquiries', badge: messagesUnread || undefined, to: '/marketing-agent/dashboard/messages' }, { label: 'Profile', detail: territoryLabel || 'Your account', to: '/marketing-agent/dashboard/profile' }]}
          alert={stats.in_progress ? { title: 'Surveys in progress', body: `${stats.in_progress} survey${stats.in_progress === 1 ? '' : 's'} in progress. Conduct a field survey to grow your commissions.`, onClick: () => navigate('/survey?agent=1') } : undefined}
          balance={{ label: 'Commission Wallet', value: formatNaira(commissions.wallet_balance), detail: `${commissions.qualified_count || 0} qualified`, testId: 'marketing-wallet-balance', cta: { label: 'Withdraw', testId: 'withdraw-commission-button', onClick: () => { setWithdrawError(''); setWithdrawOpen(true); } }, breakdown: { label: 'View breakdown', scrollTo: 'marketing-commissions' } }}
        />
        {error && (
          <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">
            Loading your workspace…
          </div>
        ) : (
          <div className="space-y-6">
            {/* Referral Invite Row (wallet balance lives in the navy hero) */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Referral & Invite Link Card */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-12">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Your Agent Referral & Signup Link
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Share this link with landlords and tenants. Accounts created through it are
                      credited to you automatically.
                    </p>
                  </div>
                  {invite?.referral_code && (
                    <button
                      type="button"
                      onClick={() => handleCopy(invite.referral_code, 'code')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-mono text-xs font-bold text-blue-700 hover:bg-blue-100"
                    >
                      {copiedField === 'code' ? <FaCheck /> : <FaCopy />}
                      {invite.referral_code}
                    </button>
                  )}
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    readOnly
                    data-testid="marketing-invite-url"
                    value={invite?.invite_url || 'Invite link unavailable right now'}
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!invite?.invite_url}
                      onClick={() => handleCopy(invite?.invite_url, 'link')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      {copiedField === 'link' ? <FaCheck /> : <FaCopy />}
                      {copiedField === 'link' ? 'Copied' : 'Copy Link'}
                    </button>
                    <button
                      type="button"
                      disabled={!invite?.invite_url}
                      onClick={handleShareInvite}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                    >
                      <FaShareAlt /> Share
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Commission History Table */}
            <section id="marketing-commissions" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                <h2 className="text-sm font-bold text-slate-800">Commission History</h2>
                <span className="text-xs font-medium text-slate-500">
                  {(commissions.commissions || []).length} records
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Referred User
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Account Type
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Stage
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Amount
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Status
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Date
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {(commissions.commissions || []).map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2.5 font-medium text-slate-800">
                          {c.new_user_name || '—'}
                        </td>
                        <td className="px-4 py-2.5 capitalize text-slate-600">
                          {c.account_type || '—'}
                        </td>
                        <td className="px-4 py-2.5 capitalize text-slate-600">
                          {String(c.stage || '—').replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-emerald-700">
                          {formatNaira(c.amount)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-md px-2 py-0.5 text-xs font-semibold capitalize ${
                              c.status === 'qualified'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {c.status || 'pending'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-500">
                          {formatDate(c.qualified_at)}
                        </td>
                      </tr>
                    ))}
                    {!(commissions.commissions || []).length && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                          No commission payouts yet. Share your referral link above to start earning.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Captured Respondents Table */}
            <section id="marketing-responses" className="marketing-agent-responses-table overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
                <h2 className="text-sm font-bold text-slate-800">
                  {t('marketing_agent.my_responses', 'My captured respondents')}
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={respondentQuery}
                    onChange={(e) => setRespondentQuery(e.target.value)}
                    placeholder="Filter by name, code, phone, LGA…"
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-primary-500"
                  />
                  <select
                    value={respondentStatus}
                    onChange={(e) => setRespondentStatus(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none"
                  >
                    <option value="all">All statuses</option>
                    <option value="completed">Completed</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Code
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Type
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Respondent
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Phone
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        LGA
                      </th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-slate-500">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredResponses.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                          {r.respondent_code}
                        </td>
                        <td className="px-4 py-2.5 capitalize text-slate-600">{r.survey_type}</td>
                        <td className="px-4 py-2.5 text-slate-800">{r.respondent_name || '—'}</td>
                        <td className="px-4 py-2.5 text-slate-600">{r.respondent_phone || '—'}</td>
                        <td className="px-4 py-2.5 text-slate-600">{r.agent_lga || '—'}</td>
                        <td className="px-4 py-2.5">
                          {r.completed_at ? (
                            <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                              Completed
                            </span>
                          ) : (
                            <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                              Draft
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!filteredResponses.length && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                          {t(
                            'marketing_agent.no_responses',
                            'No surveys captured yet. Click "Conduct Survey" to start.'
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
        <div className="mt-6">
          <MyStaffIdentityPanel compact />
        </div>
      </main>
      )}

      {/* Commission Withdrawal Modal */}

            {withdrawOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => !withdrawSubmitting && setWithdrawOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Withdraw Commission"
            data-testid="withdraw-commission-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Withdraw Commission</h2>
                <p className="text-xs text-slate-500">
                  Available balance: <strong>{formatNaira(commissions.wallet_balance)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => !withdrawSubmitting && setWithdrawOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close modal"
              >
                <FaTimes />
              </button>
            </div>

            {withdrawError && (
              <div className="mb-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {withdrawError}
              </div>
            )}

            <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Amount (₦)
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={withdrawForm.amount}
                  onChange={(e) => setWithdrawForm((prev) => ({ ...prev, amount: e.target.value }))}
                  placeholder="e.g. 5000"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Bank Name</label>
                <input
                  type="text"
                  required
                  value={withdrawForm.bank_name}
                  onChange={(e) =>
                    setWithdrawForm((prev) => ({ ...prev, bank_name: e.target.value }))
                  }
                  placeholder="e.g. GTBank, Zenith Bank, Access Bank"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Account Number (10 digits)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={withdrawForm.account_number}
                  onChange={(e) =>
                    setWithdrawForm((prev) => ({
                      ...prev,
                      account_number: e.target.value.replace(/\D/g, '').slice(0, 10),
                    }))
                  }
                  placeholder="0123456789"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Account Name
                </label>
                <input
                  type="text"
                  required
                  value={withdrawForm.account_name}
                  onChange={(e) =>
                    setWithdrawForm((prev) => ({ ...prev, account_name: e.target.value }))
                  }
                  placeholder="Full name on bank account"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={withdrawSubmitting}
                  onClick={() => setWithdrawOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={withdrawSubmitting}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {withdrawSubmitting ? 'Submitting…' : 'Submit Withdrawal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DashboardShell>
  );
};

export default MarketingAgentDashboard;