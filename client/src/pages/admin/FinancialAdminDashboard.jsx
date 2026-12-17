import DashboardKit from '../../components/common/DashboardKit';
import { byDateDesc, fmtCount, recentActivity, seriesChart, shortcutCards, statusChart } from '../../components/common/dashboardOverview';
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FaDownload } from "react-icons/fa";
import api from '../../services/api';
import { toast } from 'react-toastify';
import Button from '../../components/common/Button';
import InputDialog from '../../components/common/InputDialog';
import AdminWithdrawalModal from '../../components/admin/AdminWithdrawalModal';
import FinancialReceiptModal from '../../components/common/FinancialReceiptModal';
const maskAccount = (acct) => { const s = String(acct || '').replace(/\s+/g, ''); if (!s) return '—'; return s.length <= 4 ? '•'.repeat(s.length) : '•'.repeat(s.length - 4) + s.slice(-4); };
import TwoFactorStep from '../../components/common/TwoFactorStep';
import useRetryableAction from '../../hooks/useRetryableAction';
import DepartmentSupportEscalations from '../../components/admin/DepartmentSupportEscalations';
import RentCalculatorFeesAdmin from '../../components/admin/RentCalculatorFeesAdmin';

const FinancialAdminDashboard = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [frozenFunds, setFrozenFunds] = useState([]);
  const [stateAdmins, setStateAdmins] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [withdrawTwoFactor, setWithdrawTwoFactor] = useState(null);
  const [profile, setProfile] = useState(null);
  const [withdrawableSnapshot, setWithdrawableSnapshot] = useState({
    withdrawable_amount: 0,
    total_earned: 0,
  });
  const [activeTab, setActiveTab] = useState(() => {
    return new URLSearchParams(location.search).get('tab') || 'overview';
  });
  const [showFreezeDialog, setShowFreezeDialog] = useState(false);
  const [freezeInputs, setFreezeInputs] = useState({
    user_id: '',
    amount: '',
    reason: '',
  });
  const [showPersonalWithdrawDialog, setShowPersonalWithdrawDialog] = useState(false);
  const [txTypeFilter, setTxTypeFilter] = useState('');
  const [txStartDate, setTxStartDate] = useState('');
  const [txEndDate, setTxEndDate] = useState('');
  const [stateAdminFilter, setStateAdminFilter] = useState('');

  // Real week-over-week volume delta computed from the 30-day stats
  const weekOverWeek = useMemo(() => {
    const rows = Array.isArray(stats?.month) ? stats.month : [];
    const dated = rows
      .map((r) => ({
        date: new Date(r.date || r.month).getTime(),
        amount: Number(r.month_amount || r.amount || 0),
      }))
      .filter((r) => Number.isFinite(r.date));
    const now = Date.now();
    const day = 86400000;
    const currentWeek = dated
      .filter((r) => r.date >= now - 7 * day)
      .reduce((sum, r) => sum + r.amount, 0);
    const prevWeek = dated
      .filter((r) => r.date >= now - 14 * day && r.date < now - 7 * day)
      .reduce((sum, r) => sum + r.amount, 0);
    if (!prevWeek) return null;
    return ((currentWeek - prevWeek) / prevWeek) * 100;
  }, [stats?.month]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (txTypeFilter && tx.payment_type !== txTypeFilter) return false;
      const createdTime = tx.created_at ? new Date(tx.created_at).getTime() : null;
      if (txStartDate && createdTime && createdTime < new Date(txStartDate).getTime()) return false;
      if (txEndDate && createdTime && createdTime > new Date(txEndDate).getTime() + 86399999) return false;
      return true;
    });
  }, [transactions, txTypeFilter, txStartDate, txEndDate]);

  const filteredStateAdmins = useMemo(() => {
    if (!stateAdminFilter) return stateAdmins;
    return stateAdmins.filter((admin) => String(admin.assigned_state || '').toLowerCase().includes(stateAdminFilter.toLowerCase()));
  }, [stateAdmins, stateAdminFilter]);

  const availableTxTypes = useMemo(
    () => [...new Set(transactions.map((tx) => tx.payment_type).filter(Boolean))].sort(),
    [transactions]
  );
  const availableAdminStates = useMemo(
    () => [...new Set(stateAdmins.map((admin) => admin.assigned_state).filter(Boolean))].sort(),
    [stateAdmins]
  );

  const freezeFundsAction = useRetryableAction(
    async (inputs) => {


      await api.post('/financial-admin/funds/freeze', {
        user_id: Number(inputs.user_id),
        amount: parseFloat(inputs.amount),
        reason: String(inputs.reason || '').trim(),
      });
    },
    {
      maxRetries: 2,
      context: 'financial_admin',
      onSuccess: async () => {
        toast.success('Funds frozen successfully');
        setShowFreezeDialog(false);
        setFreezeInputs({ user_id: '', amount: '', reason: '' });
        await fetchDashboardData();
      },
      onError: (error) => {
        toast.error(error?.message || 'Failed to freeze funds');
      },
    }
  );

  const personalWithdrawAction = useRetryableAction(
    async (inputs) => {
      await api.post('/financial-admin/withdraw/request', {
        amount: parseFloat(inputs.amount),
        bank_name: String(inputs.bank_name || '').trim(),
        bank_code: String(inputs.bank_code || '').trim(),
        account_number: String(inputs.account_number || '').trim(),
        account_name: String(inputs.account_name || '').trim(),
      });
    },
    {
      maxRetries: 2,
      context: 'financial_admin',
      onSuccess: async () => {
        toast.success('Personal commission withdrawal request submitted');
        setShowPersonalWithdrawDialog(false);
        if (profile?.user_type === 'lga_financial_admin') {
          await fetchLgaFinanceData();
        } else {
          await fetchDashboardData();
        }
      },
      onError: (error) => {
        toast.error(error?.message || 'Failed to submit withdrawal request');
      },
    }
  );

  useEffect(() => {
    const initializeDashboard = async () => {
      try {

        const response = await api.get('/auth/me');
        const me = response.data.data;
        setProfile(me);

        if (!['financial_admin', 'lga_financial_admin'].includes(me.user_type)) {
          navigate('/admin');
          return;
        }

        if (me.user_type === 'lga_financial_admin') {
          await fetchLgaFinanceData();
        } else {
          await Promise.all([fetchDashboardData(), fetchLgaFinanceData()]);
        }
      } catch (error) {
        navigate('/login');
      }
    };

        initializeDashboard();
  }, [navigate]);

  // Sync internal activeTab with URL search params for sidebar highlighting
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabFromUrl = params.get('tab');
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  // When activeTab changes, update URL
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const currentTab = params.get('tab') || 'overview';
    if (activeTab !== currentTab) {
      params.set('tab', activeTab);
      navigate({ search: params.toString() }, { replace: true });
    }
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      
      const [statsRes, transactionsRes, frozenRes, adminsRes, withdrawalsRes] = await Promise.all([
                api.get(`/financial-admin/stats/realtime`),
        api.get(`/financial-admin/transactions?limit=10&page=1`),
        api.get('/financial-admin/funds/frozen'),
        api.get('/financial-admin/performance/state-admins'),
        api.get('/financial-admin/withdrawals/history')
      ]);

      setStats(statsRes.data.data);
      setTransactions(transactionsRes.data.data);
      setFrozenFunds(frozenRes.data.data);
      setStateAdmins(adminsRes.data.data);
      setWithdrawals(withdrawalsRes.data.data || []);
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchLgaFinanceData = async () => {
    try {
      const [withdrawableRes, withdrawalsRes] = await Promise.all([
                api.get('/financial-admin/commissions/withdrawable'),
        api.get('/financial-admin/withdrawals/history'),
      ]);

      setWithdrawableSnapshot(withdrawableRes.data?.data || {
        withdrawable_amount: 0,
        total_earned: 0,
      });
      setWithdrawals(withdrawalsRes.data?.data || []);
    } catch (error) {
      console.error('Error fetching LGA finance dashboard data:', error);
      toast.error(error.response?.data?.message || 'Failed to load LGA finance dashboard');
    } finally {
      setLoading(false);
    }
  };

  const downloadCommissionStatement = async () => {
    try {
      const res = await api.get('/payments/commission-statement.pdf', { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'commission-statement.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to download statement');
    }
  };

  const openFreezeDialog = () => {
    setFreezeInputs({ user_id: '', amount: '', reason: '' });
    setShowFreezeDialog(true);
  };

  const handleFreezeFunds = async (inputs) => {
    const userId = Number(inputs.user_id);
    const amount = Number(inputs.amount);
    const reason = String(inputs.reason || '').trim();

    if (!Number.isInteger(userId) || userId <= 0) {
      toast.error('Please enter a valid user ID');
      return;
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }

    if (!reason) {
      toast.error('Please provide a reason');
      return;
    }

    setFreezeInputs({
      user_id: String(userId),
      amount: String(amount),
      reason,
    });

    await freezeFundsAction.execute({
      user_id: userId,
      amount,
      reason,
    });
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      minimumFractionDigits: 0
    }).format(amount || 0);
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-NG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (profile?.user_type === 'lga_financial_admin') {
    const withdrawalTotal = withdrawals.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const pendingCount = withdrawals.filter((item) => String(item.status || '').toLowerCase() === 'pending').length;

    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-emerald-100/40 p-6">
        <div className="mx-auto max-w-6xl space-y-6">
<div id="lga-finance-overview">
<DashboardKit
          title="LGA Financial Admin"
          subtitle="Commission earnings and withdrawal requests in your LGA."
          heroStats={[
            { label: 'Total Earned', value: formatCurrency(withdrawableSnapshot.total_earned || 0), detail: 'commission earnings' },
            { label: 'Withdrawal Requests', value: fmtCount(withdrawals.length), detail: `${fmtCount(pendingCount)} pending` },
            { label: 'Total Requested', value: formatCurrency(withdrawalTotal), detail: 'all requests' },
          ]}
          statCards={[
            { label: 'Total Earned', value: formatCurrency(withdrawableSnapshot.total_earned || 0), detail: 'commission earnings', scrollTo: 'lga-finance-withdrawals' },
            { label: 'Withdrawal Requests', value: fmtCount(withdrawals.length), detail: `${fmtCount(pendingCount)} pending`, scrollTo: 'lga-finance-withdrawals' },
            { label: 'Pending Withdrawals', value: fmtCount(pendingCount), detail: 'awaiting decision', scrollTo: 'lga-finance-withdrawals' },
            { label: 'Total Requested', value: formatCurrency(withdrawalTotal), detail: 'all withdrawal requests', scrollTo: 'lga-finance-withdrawals' },
            ...shortcutCards([
              { label: 'Calculator Fees', description: 'Rent calculator fee earnings in your LGA', scrollTo: 'lga-finance-calculator-fees' },
              { label: 'Withdrawal History', description: 'Past withdrawal requests', badge: withdrawals.length, scrollTo: 'lga-finance-withdrawals' },
            ]),
          ]}
          chart={statusChart('Withdrawals by status', withdrawals, (w) => w.status,
            [['Pending', ['pending']], ['Completed', ['completed', 'processed']], ['Rejected', ['rejected']], ['Failed', ['failed', 'reversed']]],
            'Real withdrawal requests')}
          activity={recentActivity(
            byDateDesc(withdrawals, (w) => w.requested_at || w.created_at).map((w) => ({
              type: 'payment',
              title: `Withdrawal ${formatCurrency(w.amount)}`,
              detail: [w.bank_name, String(w.status || 'pending')].filter(Boolean).join(' · '),
              date: w.requested_at || w.created_at,
            })),
            { label: 'View all', scrollTo: 'lga-finance-withdrawals' },
          )}
          scope={profile.assigned_city ? `${profile.assigned_city} LGA` : profile.assigned_state || ""}
          actions={[{ label: 'Overview', detail: 'Earnings summary', scrollTo: 'lga-finance-overview' }, { label: 'Withdraw', detail: 'Request payout', onClick: () => setShowPersonalWithdrawDialog(true) }, { label: 'History', detail: pendingCount ? `${pendingCount} pending` : `${withdrawals.length} requests`, badge: pendingCount || undefined, scrollTo: 'lga-finance-withdrawals' }, { label: 'Refresh', detail: 'Reload finance data', onClick: fetchLgaFinanceData }]}
          alert={{ title: 'Withdrawal requests to review', body: pendingCount ? `${pendingCount} withdrawal request${pendingCount === 1 ? '' : 's'} pending in your LGA.` : 'Review pending withdrawal requests in your LGA.', scrollTo: 'lga-finance-withdrawals' }}
          services={[{ label: 'Refresh', description: 'Reload finance data', onClick: fetchLgaFinanceData }]}
          balance={{ label: 'Withdrawable Balance', value: formatCurrency(withdrawableSnapshot.withdrawable_amount || 0), cta: { label: 'Withdraw', onClick: () => setShowPersonalWithdrawDialog(true) }, breakdown: { scrollTo: 'lga-finance-withdrawals' } }}
        />
        </div>
          <div id="lga-finance-withdrawals" className="fin-admin-reports-section rounded-lg bg-white p-6 shadow">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Withdrawal History</h2>
                <p className="text-sm text-gray-500">
                  Total requested: {formatCurrency(withdrawalTotal)}
                </p>
              </div>
              <button
                type="button"
                onClick={fetchLgaFinanceData}
                className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Refresh
              </button>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">Date</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">Amount</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">Bank</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">Status</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">Failure Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {withdrawals.length === 0 ? (
                    <tr>
                        <td colSpan="5" className="px-4 py-8 text-center text-gray-500">
                          No withdrawal requests yet.
                        </td>
                    </tr>
                  ) : (
                    withdrawals.map((withdrawal) => (
                      <tr key={withdrawal.id}>
                        <td className="px-4 py-3 text-gray-600">{formatDate(withdrawal.requested_at || withdrawal.created_at)}</td>
                        <td className="px-4 py-3 font-semibold text-gray-900">{formatCurrency(withdrawal.amount)}</td>
                        <td className="px-4 py-3 text-gray-600">{withdrawal.bank_name || '-'}</td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold capitalize text-gray-700">
                            {withdrawal.status || 'pending'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-red-600">
                          {withdrawal.payout_failed_reason || '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <FinancialReceiptModal
        open={docModal.open}
        kind={docModal.kind}
        recordId={docModal.recordId}
        onClose={() => setDocModal({ open: false, kind: null, recordId: null })}
      />
      <AdminWithdrawalModal
            isOpen={showPersonalWithdrawDialog}
            onClose={() => setShowPersonalWithdrawDialog(false)}
            onSubmit={async (formData) => {
              await personalWithdrawAction.execute(formData);
            }}
            isLoading={personalWithdrawAction.isLoading}
            confirmLabel="Submit Withdrawal Request"
          />
          <div id="lga-finance-calculator-fees" className="mt-4">
            <RentCalculatorFeesAdmin />
          </div>
        </div>
      </div>
    );
  }

    const pendingCount = withdrawals.filter((item) => String(item.status || '').toLowerCase() === 'pending').length;

    return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-blue-100/40 p-6">
      <div className="mx-auto max-w-7xl">
        <div className="space-y-6">
<DashboardKit
          activeValue={activeTab}
          title="Financial Admin"
          subtitle="National payments, commissions, withdrawals and frozen funds."
          heroStats={[
            { label: 'Volume (7 Days)', value: formatCurrency(stats?.week?.week_amount || 0), detail: weekOverWeek !== null ? `${weekOverWeek >= 0 ? '+' : ''}${weekOverWeek.toFixed(1)}% vs previous week` : 'no prior week data yet' },
            { label: "Today's Transactions", value: fmtCount(stats?.today?.reduce((sum, t) => sum + (t.today_count || 0), 0)), detail: formatCurrency(stats?.today?.reduce((sum, t) => sum + (t.today_amount || 0), 0)) },
            { label: 'Frozen Funds', value: formatCurrency(frozenFunds?.reduce((sum, f) => sum + (f.amount || 0), 0)), detail: `${fmtCount(frozenFunds?.length)} active freezes` },
          ]}
          statCards={[
            { label: 'Total Volume (7 Days)', value: formatCurrency(stats?.week?.week_amount || 0), detail: weekOverWeek !== null ? `${weekOverWeek >= 0 ? '+' : ''}${weekOverWeek.toFixed(1)}% vs previous week` : 'No prior week data yet', onClick: () => setActiveTab('transactions') },
            { label: "Today's Transactions", value: fmtCount(stats?.today?.reduce((sum, t) => sum + (t.today_count || 0), 0)), detail: `${formatCurrency(stats?.today?.reduce((sum, t) => sum + (t.today_amount || 0), 0))} total`, onClick: () => setActiveTab('transactions') },
            { label: 'State Admins', value: fmtCount(stateAdmins?.length), detail: `${formatCurrency(stateAdmins?.reduce((sum, a) => sum + (a.total_pending || 0), 0))} pending commissions`, onClick: () => setActiveTab('state-admins') },
            { label: 'Frozen Funds', value: formatCurrency(frozenFunds?.reduce((sum, f) => sum + (f.amount || 0), 0)), detail: `${fmtCount(frozenFunds?.length)} active freezes`, onClick: () => setActiveTab('frozen-funds') },
            { label: 'Pending Withdrawals', value: fmtCount(pendingCount), detail: 'awaiting review', onClick: () => setActiveTab('withdrawals') },
            { label: 'Recent Transactions', value: fmtCount(transactions.length), detail: 'latest payments loaded', onClick: () => setActiveTab('transactions') },
            ...shortcutCards([
              { label: 'Escalations', description: 'Support escalations needing finance action', onClick: () => setActiveTab('support-escalations') },
              { label: 'Calculator Fees', description: 'Rent calculator fee earnings', onClick: () => setActiveTab('calculator-fees') },
              { label: 'Audit Trail', description: 'Finance activity and audit history', badge: transactions.length, onClick: () => setActiveTab('audit-trail') },
            ]),
          ]}
          chart={seriesChart('Transaction Volume (30 Days)', stats?.month,
            (d) => d.date || d.month, (d) => d.month_amount ?? d.amount,
            { subtitle: 'Daily payment volume', currency: true, formatValue: (v) => formatCurrency(v) })}
          activity={recentActivity(
            byDateDesc(transactions, (t) => t.created_at).map((t) => ({
              type: 'payment',
              title: `${String(t.payment_type || 'Payment').replace(/_/g, ' ')} · ${formatCurrency(t.amount)}`,
              detail: [t.user_name, t.property_state, t.payment_status].filter(Boolean).join(' · '),
              date: t.created_at,
            })),
            { label: 'View all', onClick: () => setActiveTab('transactions') },
          )}
          scope="National"
          actions={[{ label: 'Overview', detail: 'National finance summary', value: 'overview', onClick: () => setActiveTab('overview') }, { label: 'Transactions', detail: 'Payments and commissions', value: 'transactions', onClick: () => setActiveTab('transactions') }, { label: 'Withdrawals', detail: pendingCount ? `${pendingCount} pending` : 'Payout requests', badge: pendingCount || undefined, value: 'withdrawals', onClick: () => setActiveTab('withdrawals') }, { label: 'Frozen Funds', detail: frozenFunds?.length ? `${frozenFunds.length} active freezes` : 'Held balances', badge: frozenFunds?.length || undefined, value: 'frozen-funds', onClick: () => setActiveTab('frozen-funds') }]}
          alert={{ title: 'Withdrawals and frozen funds', body: pendingCount ? `${pendingCount} withdrawal request${pendingCount === 1 ? '' : 's'} pending review.` : 'Review withdrawals and frozen funds awaiting action.', onClick: () => setActiveTab('withdrawals') }}
          services={[{ label: 'Freeze Funds', description: 'Hold a user balance pending review', onClick: openFreezeDialog }, { label: 'Request Withdrawal', description: 'Withdraw your own commission earnings', onClick: () => setShowPersonalWithdrawDialog(true) }, { label: 'Commission Statement', description: 'Download your commission statement', onClick: downloadCommissionStatement }]}
          servicesViewAll={{ onClick: () => setActiveTab('transactions') }}
        />
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
          <p className="text-xs font-medium text-emerald-800">
            Withdrawal Access: Enabled. You can request your personal commission withdrawal from this dashboard.
          </p>
        </div>

        {/* Tabs */}
        <div className="fin-admin-reports-section bg-white rounded-lg shadow">

          <div className="p-6">
            {activeTab === 'support-escalations' && (
              <div className="fin-admin-escalations-section">
                <DepartmentSupportEscalations department="finance" title="Finance Support Escalations" />
              </div>
            )}

            {activeTab === 'transactions' && (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-lg font-semibold">All Transactions</h3>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <select
                      value={txTypeFilter}
                      onChange={(e) => setTxTypeFilter(e.target.value)}
                      className="rounded border px-3 py-1 text-sm"
                    >
                      <option value="">All Types</option>
                      {availableTxTypes.map((type) => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={txStartDate}
                      onChange={(e) => setTxStartDate(e.target.value)}
                      className="rounded border px-3 py-1 text-sm"
                      placeholder="Start Date"
                    />
                    <input
                      type="date"
                      value={txEndDate}
                      onChange={(e) => setTxEndDate(e.target.value)}
                      className="rounded border px-3 py-1 text-sm"
                      placeholder="End Date"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead>
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          ID
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Date
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          User
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Type
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Amount
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Commission
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Wallet Credit
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {filteredTransactions.map((transaction) => (
                        <tr key={transaction.id}>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {transaction.id}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {formatDate(transaction.created_at)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm font-medium text-gray-900">
                              {transaction.user_name}
                            </div>
                            <div className="text-sm text-gray-500">
                              {transaction.user_email}
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800">
                              {transaction.payment_type}
                            </span>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                            {formatCurrency(transaction.amount)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {formatCurrency(transaction.commission_amount || 0)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            <div className="font-semibold">
                              {formatCurrency(transaction.wallet_credit_amount || 0)}
                            </div>
                            {(Number(transaction.wallet_pending_amount || 0) > 0 ||
                              Number(transaction.wallet_cleared_amount || 0) > 0) && (
                              <div className="mt-1 text-xs text-gray-500">
                                Pending: {formatCurrency(transaction.wallet_pending_amount || 0)}
                                {' '}| Cleared: {formatCurrency(transaction.wallet_cleared_amount || 0)}
                              </div>
                            )}
                            {transaction.wallet_owner_name && (
                              <div className="mt-1 text-xs text-gray-500">
                                To: {transaction.wallet_owner_name}
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                                transaction.payment_status === 'completed'
                                  ? 'bg-green-100 text-green-800'
                                  : transaction.payment_status === 'pending'
                                  ? 'bg-yellow-100 text-yellow-800'
                                  : 'bg-red-100 text-red-800'
                              }`}>
                                {transaction.payment_status}
                              </span>
                              {['completed', 'refunded'].includes(String(transaction.payment_status || '').toLowerCase()) && (
                                <button
                                  type="button"
                                  onClick={() => setDocModal({ open: true, kind: 'payment', recordId: transaction.id })}
                                  className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                                >
                                  View Receipt
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'state-admins' && (
              <div className="fin-admin-settlements-section space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-lg font-semibold">State Admin Performance</h3>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <select
                      value={stateAdminFilter}
                      onChange={(e) => setStateAdminFilter(e.target.value)}
                      className="rounded border px-3 py-1 text-sm"
                    >
                      <option value="">All States</option>
                      {availableAdminStates.map((stateName) => (
                        <option key={stateName} value={stateName}>{stateName}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead>
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Admin
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Location
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Commission Rate
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Pending
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Paid
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Managed Users
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {filteredStateAdmins.map((admin) => (
                        <tr key={admin.id}>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm font-medium text-gray-900">
                              {admin.full_name}
                            </div>
                            <div className="text-sm text-gray-500">
                              {admin.email}
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {admin.assigned_state}
                            {admin.assigned_city && `, ${admin.assigned_city}`}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {(admin.admin_commission_rate * 100).toFixed(1)}%
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                            {formatCurrency(admin.pending_commission || 0)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {formatCurrency(admin.paid_commission || 0)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {admin.managed_users || 0}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                              admin.is_active
                                ? 'bg-green-100 text-green-800'
                                : 'bg-red-100 text-red-800'
                            }`}>
                              {admin.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'frozen-funds' && (
              <div className="fin-admin-refunds-section space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-lg font-semibold">Frozen Funds</h3>
                  <Button onClick={openFreezeDialog} variant="danger" size="small">
                    Freeze Funds
                  </Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead>
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          User
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Amount
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Reason
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Frozen By
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Date
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {frozenFunds.map((fund) => (
                        <tr key={fund.id}>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm font-medium text-gray-900">
                              {fund.user_name}
                            </div>
                            <div className="text-sm text-gray-500">
                              {fund.user_email}
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                            {formatCurrency(fund.amount)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {fund.reason}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {fund.frozen_by_name}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {formatDate(fund.frozen_at)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                              fund.status === 'frozen'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-green-100 text-green-800'
                            }`}>
                              {fund.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'withdrawals' && (
              <div className="fin-admin-settlements-section space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-lg font-semibold">Withdrawal History</h3>
                  <button
                    onClick={() => {
                      const csvContent = "data:text/csv;charset=utf-8," 
                        + "Date,Amount,Bank,Account Number,Status\n"
                        + withdrawals.map(w => 
                            `${formatDate(w.requested_at)},${w.amount},${w.bank_name},${w.account_number},${w.status}`
                          ).join("\n");
                      const encodedUri = encodeURI(csvContent);
                      const link = document.createElement("a");
                      link.setAttribute("href", encodedUri);
                      link.setAttribute("download", "withdrawals.csv");
                      document.body.appendChild(link);
                      link.click();
                    }}
                    className="flex items-center text-sm text-blue-600 hover:text-blue-800"
                  >
                    <FaDownload className="h-4 w-4 mr-1" />
                    Export CSV
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead>
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Date
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Amount
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Bank
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Account Number
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Status
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Processed
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Failure Reason
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {withdrawals.map((withdrawal) => (
                        <tr key={withdrawal.id}>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {formatDate(withdrawal.requested_at)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                            {formatCurrency(withdrawal.amount)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {withdrawal.bank_name}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {maskAccount(withdrawal.account_number)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                              withdrawal.status === 'pending'
                                ? 'bg-yellow-100 text-yellow-800'
                                : withdrawal.status === 'completed'
                                ? 'bg-green-100 text-green-800'
                                : withdrawal.status === 'failed'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-gray-100 text-gray-800'
                            }`}>
                              {withdrawal.status}
                            </span>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {withdrawal.processed_at ? formatDate(withdrawal.processed_at) : 'Pending'}
                          </td>
                          <td className="px-6 py-4 text-sm text-red-600">
                            {withdrawal.payout_failed_reason || '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'calculator-fees' && (
              <div className="fin-admin-calculator-fees-section">
                <RentCalculatorFeesAdmin />
              </div>
            )}

            {activeTab === 'audit-trail' && (
              <div className="fin-admin-audit-section space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-lg font-semibold">Transaction Audit Trail</h3>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <select className="rounded border px-3 py-1 text-sm">
                      <option>All Actions</option>
                      <option>funds_frozen</option>
                      <option>commission_earned</option>
                      <option>withdrawal_requested</option>
                    </select>
                    <input
                      type="date"
                      className="rounded border px-3 py-1 text-sm"
                      placeholder="Start Date"
                    />
                    <input
                      type="date"
                      className="border rounded px-3 py-1 text-sm"
                      placeholder="End Date"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead>
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Action
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          User
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Admin
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Amount
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Description
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Date
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {/* Audit trail data would go here */}
                      <tr>
                        <td colSpan="6" className="px-6 py-4 text-center text-gray-500">
                          Audit trail data will appear here when available
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>

        <InputDialog
          isOpen={showFreezeDialog}
          onConfirm={handleFreezeFunds}
          onCancel={() => setShowFreezeDialog(false)}
          title="Freeze User Funds"
          message="Enter the user ID, amount, and reason for this freeze action."
          type="danger"
          confirmText="Freeze Funds"
          cancelText="Cancel"
          isLoading={freezeFundsAction.isLoading}
          initialValues={freezeInputs}
          inputs={[
            {
              name: 'user_id',
              label: 'User ID',
              type: 'number',
              placeholder: 'Enter user ID',
              required: true,
              validate: (value) => {
                const num = Number(value);
                return Number.isInteger(num) && num > 0
                  ? true
                  : 'Please enter a valid user ID';
              },
            },
            {
              name: 'amount',
              label: 'Amount (NGN)',
              type: 'number',
              placeholder: 'Enter amount to freeze',
              required: true,
              validate: (value) => {
                const num = Number(value);
                return Number.isFinite(num) && num > 0
                  ? true
                  : 'Please enter a valid amount';
              },
            },
            {
              name: 'reason',
              label: 'Reason',
              type: 'textarea',
              placeholder: 'Enter reason for freezing these funds',
              rows: 3,
              required: true,
              validate: (value) => String(value || '').trim().length > 0
                ? true
                : 'Reason is required',
            },
          ]}
        />

        <AdminWithdrawalModal
          isOpen={showPersonalWithdrawDialog}
          onClose={() => setShowPersonalWithdrawDialog(false)}
          onSubmit={async (formData) => {
            try {
              await personalWithdrawAction.execute(formData);
            } catch (err) {
              if (err?.code === 'OTP_REQUIRED' && err?.status === 428) {
                setWithdrawTwoFactor({
                  method: err?.details?.method === 'totp' ? 'totp' : 'sms',
                  inputs: formData,
                });
              } else {
                toast.error(err?.message || 'Failed to submit withdrawal request');
              }
            }
          }}
          isLoading={personalWithdrawAction.isLoading}
          confirmLabel="Submit Withdrawal Request"
                />

        {withdrawTwoFactor && (
          <TwoFactorStep
            method={withdrawTwoFactor.method}
            onVerified={async (code) => {
              const body = {
                amount: parseFloat(withdrawTwoFactor.inputs.amount),
                bank_name: String(withdrawTwoFactor.inputs.bank_name || '').trim(),
                bank_code: String(withdrawTwoFactor.inputs.bank_code || '').trim(),
                account_number: String(withdrawTwoFactor.inputs.account_number || '').trim(),
                account_name: String(withdrawTwoFactor.inputs.account_name || '').trim(),
                ...(withdrawTwoFactor.method === 'totp' ? { totp_code: code } : { otp: code }),
              };
              try {
                await api.post('/financial-admin/withdraw/request', body);
                toast.success('Personal commission withdrawal request submitted');
                setWithdrawTwoFactor(null);
                setShowPersonalWithdrawDialog(false);
                if (profile?.user_type === 'lga_financial_admin') {
                  await fetchLgaFinanceData();
                } else {
                  await fetchDashboardData();
                }
              } catch (verifyError) {
                throw verifyError;
              }
            }}
            onCancel={() => setWithdrawTwoFactor(null)}
          />
        )}
        </div>
      </div>
    </div>
  );
};

export default FinancialAdminDashboard;
