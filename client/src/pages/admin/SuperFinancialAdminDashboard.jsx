import DashboardKit from '../../components/common/DashboardKit';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  FaChartLine,
  FaDownload,
  FaExclamationTriangle,
  FaMoneyBillWave,
  FaSearch,
  FaShieldAlt,
  FaUsers,
} from 'react-icons/fa';
import { toast } from 'react-toastify';
import api from '../../services/api';
import AdminWithdrawalModal from '../../components/admin/AdminWithdrawalModal';
import FinancialReceiptModal from '../../components/common/FinancialReceiptModal';
const maskAccount = (acct) => { const s = String(acct || '').replace(/\s+/g, ''); if (!s) return '—'; return s.length <= 4 ? '•'.repeat(s.length) : '•'.repeat(s.length - 4) + s.slice(-4); };
import TwoFactorStep from '../../components/common/TwoFactorStep';
import DepartmentSupportEscalations from '../../components/admin/DepartmentSupportEscalations';
import RentCalculatorFeesAdmin from '../../components/admin/RentCalculatorFeesAdmin';
import { useAuth } from '../../hooks/useAuth';

const currency = (value) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 0,
  }).format(Number(value || 0));

const dateLabel = (value) => {
  if (!value) return 'N/A';
  return new Date(value).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const SuperFinancialAdminDashboard = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState(null);
  const [recentTransactions, setRecentTransactions] = useState([]);
  const [frozenFunds, setFrozenFunds] = useState([]);
  const [statePerformance, setStatePerformance] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [docModal, setDocModal] = useState({ open: false, kind: null, recordId: null });
  const [pendingWithdrawals, setPendingWithdrawals] = useState([]);
  const [recentWithdrawalDecisions, setRecentWithdrawalDecisions] = useState([]);
  const [pendingWithdrawalsLoading, setPendingWithdrawalsLoading] = useState(true);
  const [pendingWithdrawalsError, setPendingWithdrawalsError] = useState('');
  const [actionLoadingIds, setActionLoadingIds] = useState([]);
  const [withdrawalDecision, setWithdrawalDecision] = useState({
    open: false,
    withdrawal: null,
    action: '',
    note: '',
  });
  const [filters, setFilters] = useState({
    reference: '',
    txType: '',
    state: '',
    fromDate: '',
    toDate: '',
  });
  const [showPersonalWithdrawDialog, setShowPersonalWithdrawDialog] = useState(false);
  const [submittingPersonalWithdraw, setSubmittingPersonalWithdraw] = useState(false);
  const [withdrawTwoFactor, setWithdrawTwoFactor] = useState(null);
  const [decisionTwoFactor, setDecisionTwoFactor] = useState(null);

  useEffect(() => {
    const role = String(user?.user_type || '').toLowerCase();
    if (role && role !== 'super_financial_admin') {
      navigate('/admin', { replace: true });
      return;
    }

    let active = true;

    const boot = async () => {
      try {
        const results = await Promise.allSettled([
          api.get('/financial-admin/stats/realtime'),
          api.get('/financial-admin/transactions?limit=20&page=1'),
          api.get('/financial-admin/funds/frozen'),
          api.get('/financial-admin/performance/state-admins'),
          api.get('/financial-admin/withdrawals/history')
        ]);

        if (!active) return;

        if (results[0].status === 'fulfilled') setStats(results[0].value?.data?.data || null);
        else console.error('Failed to load stats:', results[0].reason);

        if (results[1].status === 'fulfilled') setRecentTransactions(results[1].value?.data?.data || []);
        else console.error('Failed to load transactions:', results[1].reason);

        if (results[2].status === 'fulfilled') setFrozenFunds(results[2].value?.data?.data || []);
        else console.error('Failed to load frozen funds:', results[2].reason);

        if (results[3].status === 'fulfilled') setStatePerformance(results[3].value?.data?.data || []);
        else console.error('Failed to load state performance:', results[3].reason);

        if (results[4].status === 'fulfilled') setWithdrawals(results[4].value?.data?.data || []);
        else console.error('Failed to load withdrawals:', results[4].reason);
      } catch (error) {
        console.error('Super financial dashboard init error:', error);
        const status = error?.response?.status;
        if ((status === 401 || status === 403) && active) {
          navigate('/login', { replace: true });
        } else if (active) {
          toast.error('Unable to load dashboard data. Please refresh.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    boot();
    (async () => {
      await fetchPendingWithdrawals();
    })();

    return () => {
      active = false;
    };
  }, [navigate, user?.user_type]);

  useEffect(() => {
    if (loading) return;

    const panel = new URLSearchParams(location.search).get('panel');
    if (!panel) return;

    const section = document.getElementById(`super-financial-${panel}`);
    if (section) {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.search, loading]);

  const totals = useMemo(() => {
    const todayCount = (stats?.today || []).reduce((sum, item) => sum + Number(item.today_count || 0), 0);
    const todayAmount = (stats?.today || []).reduce((sum, item) => sum + Number(item.today_amount || 0), 0);
    const weekAmount = Number(stats?.week?.week_amount || 0);
    const monthAmount = Number(stats?.month?.month_amount || 0);
    const frozenAmount = (frozenFunds || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);

    return {
      todayCount,
      todayAmount,
      weekAmount,
      monthAmount,
      frozenAmount,
    };
  }, [stats, frozenFunds]);

  const monthlyTrend = useMemo(() => {
    const source = Array.isArray(stats?.month) ? stats.month : [];
    const normalized = source
      .map((item) => ({
        label: item.date || item.month || 'N/A',
        amount: Number(item.month_amount || item.amount || 0),
      }))
      .slice(-8);

    const max = normalized.reduce((m, item) => Math.max(m, item.amount), 0);
    return normalized.map((item) => ({
      ...item,
      widthPct: max > 0 ? Math.max(8, Math.round((item.amount / max) * 100)) : 8,
    }));
  }, [stats]);

  const filteredTransactions = useMemo(() => {
    return recentTransactions.filter((tx) => {
      const ref = String(tx.reference || tx.id || '').toLowerCase();
      const type = String(tx.payment_type || tx.type || '').toLowerCase();
      const createdAt = tx.created_at || tx.date;
      const createdTime = createdAt ? new Date(createdAt).getTime() : null;

      const byReference = !filters.reference || ref.includes(filters.reference.toLowerCase());
      const byType = !filters.txType || type === filters.txType.toLowerCase();
      const byFrom = !filters.fromDate || (createdTime && createdTime >= new Date(filters.fromDate).getTime());
      const byTo = !filters.toDate || (createdTime && createdTime <= new Date(filters.toDate).getTime() + 86399999);

      return byReference && byType && byFrom && byTo;
    });
  }, [recentTransactions, filters.reference, filters.txType, filters.fromDate, filters.toDate]);

  const filteredStatePerformance = useMemo(() => {
    return statePerformance.filter((row) => {
      const stateName = String(row.assigned_state || '').toLowerCase();
      const matchesState = !filters.state || stateName.includes(filters.state.toLowerCase());
      return matchesState;
    });
  }, [statePerformance, filters.state]);

  const pendingWithdrawalsCount = useMemo(() => pendingWithdrawals.length, [pendingWithdrawals]);

  const commissionHealth = useMemo(() => {
    const pendingTotal = filteredStatePerformance.reduce(
      (sum, row) => sum + Number(row.pending_commissions || row.total_pending || 0),
      0
    );
    const withdrawnTotal = filteredStatePerformance.reduce(
      (sum, row) => sum + Number(row.total_withdrawn || 0),
      0
    );
    const denominator = pendingTotal + withdrawnTotal;
    const pendingRatio = denominator > 0 ? (pendingTotal / denominator) * 100 : 0;

    let label = 'Commission Check: Healthy';
    let chipClass = 'bg-green-100 text-green-700';
    if (pendingRatio >= 35) {
      label = 'Commission Check: Needs Attention';
      chipClass = 'bg-red-100 text-red-700';
    } else if (pendingRatio >= 15) {
      label = 'Commission Check: Monitor';
      chipClass = 'bg-amber-100 text-amber-700';
    }

    return {
      label,
      chipClass,
      pendingTotal,
      withdrawnTotal,
    };
  }, [filteredStatePerformance]);

  const exportCsv = (filename, rows) => {
    if (!rows || rows.length === 0) return;

    const keys = Array.from(
      rows.reduce((set, row) => {
        Object.keys(row || {}).forEach((key) => set.add(key));
        return set;
      }, new Set())
    );

    const csv = [
      keys.join(','),
      ...rows.map((row) =>
        keys
          .map((key) => {
            const raw = row?.[key];
            const value = raw === null || raw === undefined ? '' : String(raw);
            return `"${value.replace(/"/g, '""')}"`;
          })
          .join(',')
      ),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  };

  const setActionLoading = (withdrawalId, isLoading) => {
    setActionLoadingIds((current) => {
      if (isLoading) {
        return current.includes(withdrawalId) ? current : [...current, withdrawalId];
      }
      return current.filter((id) => id !== withdrawalId);
    });
  };

  const openWithdrawalDecision = (withdrawal, action) => {
    setWithdrawalDecision({
      open: true,
      withdrawal,
      action,
      note: action === 'approve' ? 'Approved by SFA review' : '',
    });
  };

  const closeWithdrawalDecision = () => {
    setWithdrawalDecision({
      open: false,
      withdrawal: null,
      action: '',
      note: '',
    });
  };

  const submitWithdrawalDecision = async () => {
    const { withdrawal, action, note } = withdrawalDecision;

    if (!withdrawal || !action) return;

    if (action === 'reject' && !note.trim()) {
      toast.error('Add a rejection reason before rejecting this withdrawal');
      return;
    }

    setActionLoading(withdrawal.id, true);
    try {
      await api.post(`/financial-admin/withdrawals/${withdrawal.id}/${action}`, {
        admin_note: note.trim(),
      });
      toast.success(
        action === 'approve'
          ? 'Withdrawal approved and payout initiated'
          : 'Withdrawal rejected and funds returned'
      );
      closeWithdrawalDecision();
      await fetchPendingWithdrawals();
      const historyRes = await api.get('/financial-admin/withdrawals/history');
      setWithdrawals(historyRes.data?.data || []);
    } catch (error) {
      if (error?.response?.status === 428 && error?.response?.data?.code === 'OTP_REQUIRED') {
        setDecisionTwoFactor({
          method: error.response.data.method === 'totp' ? 'totp' : 'sms',
          withdrawal,
          action,
          note: note.trim(),
        });
      } else {
        toast.error(error.response?.data?.message || `Failed to ${action} withdrawal`);
      }
    } finally {
      setActionLoading(withdrawal.id, false);
    }
  };

  const verifyDecisionTwoFactor = async (code) => {
    const current = decisionTwoFactor;
    try {
      await api.post(`/financial-admin/withdrawals/${current.withdrawal.id}/${current.action}`, {
        admin_note: current.note,
        ...(current.method === 'totp' ? { totp_code: code } : { otp: code }),
      });
      toast.success(
        current.action === 'approve'
          ? 'Withdrawal approved and payout initiated'
          : 'Withdrawal rejected and funds returned'
      );
      setDecisionTwoFactor(null);
      closeWithdrawalDecision();
      await fetchPendingWithdrawals();
      const historyRes = await api.get('/financial-admin/withdrawals/history');
      setWithdrawals(historyRes.data?.data || []);
    } catch (error) {
      throw error;
    }
  };

  const fetchPendingWithdrawals = async () => {
    setPendingWithdrawalsLoading(true);
    setPendingWithdrawalsError('');

    try {
      const response = await api.get('/financial-admin/withdrawals/pending');
      const data = response.data?.data;
      if (Array.isArray(data)) {
        setPendingWithdrawals(data);
        setRecentWithdrawalDecisions([]);
      } else {
        setPendingWithdrawals(data?.pending || []);
        setRecentWithdrawalDecisions(data?.recent_decisions || []);
      }
    } catch (error) {
      const status = error?.response?.status;
      if (status === 403) {
        setPendingWithdrawalsError('Direct withdrawal permission is required to review pending admin withdrawals.');
      } else {
        setPendingWithdrawalsError('Unable to load pending admin withdrawals at this time.');
      }
    } finally {
      setPendingWithdrawalsLoading(false);
    }
  };

  const submitPersonalWithdrawal = async (formData) => {
    try {
      setSubmittingPersonalWithdraw(true);
      await api.post('/financial-admin/withdraw/request', {
        amount: parseFloat(formData.amount),
        bank_name: String(formData.bank_name || '').trim(),
        bank_code: String(formData.bank_code || '').trim(),
        account_number: String(formData.account_number || '').trim(),
        account_name: String(formData.account_name || '').trim(),
      });
      toast.success('Personal commission withdrawal request submitted');
      setShowPersonalWithdrawDialog(false);
    } catch (error) {
      if (error?.response?.status === 428 && error?.response?.data?.code === 'OTP_REQUIRED') {
        setWithdrawTwoFactor({
          method: error.response.data.method === 'totp' ? 'totp' : 'sms',
          inputs: formData,
        });
      } else {
        toast.error(error.response?.data?.message || 'Failed to submit withdrawal request');
      }
    } finally {
      setSubmittingPersonalWithdraw(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600" />
      </div>
    );
  }

    return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-blue-100/40 p-6">
              {withdrawTwoFactor && (
        <TwoFactorStep
          method={withdrawTwoFactor.method}
          onVerified={async (code) => {
            const inputs = withdrawTwoFactor.inputs;
            try {
              await api.post('/financial-admin/withdraw/request', {
                amount: parseFloat(inputs.amount),
                bank_name: String(inputs.bank_name || '').trim(),
                bank_code: String(inputs.bank_code || '').trim(),
                account_number: String(inputs.account_number || '').trim(),
                account_name: String(inputs.account_name || '').trim(),
                ...(withdrawTwoFactor.method === 'totp' ? { totp_code: code } : { otp: code }),
              });
              toast.success('Personal commission withdrawal request submitted');
              setWithdrawTwoFactor(null);
              setShowPersonalWithdrawDialog(false);
            } catch (error) {
              throw error;
            }
          }}
          onCancel={() => setWithdrawTwoFactor(null)}
        />
      )}
      {decisionTwoFactor && (
        <TwoFactorStep
          method={decisionTwoFactor.method}
          onVerified={verifyDecisionTwoFactor}
          onCancel={() => setDecisionTwoFactor(null)}
        />
      )}
      <div className="mx-auto max-w-7xl">
        <div className="space-y-6">
<DashboardKit
          title="Super Financial Admin"
          scope="National"
          actions={[{ label: 'Overview', detail: 'National finance summary', scrollTo: 'super-financial-overview' }, { label: 'Transactions', detail: recentTransactions.length ? `${recentTransactions.length} recent` : 'Payments and commissions', scrollTo: 'super-financial-transactions' }, { label: 'Withdrawals', detail: pendingWithdrawalsCount ? `${pendingWithdrawalsCount} pending` : 'Commission payouts', badge: pendingWithdrawalsCount || undefined, scrollTo: 'super-financial-pending-withdrawals' }, { label: 'Frozen Funds', detail: frozenFunds.length ? `${frozenFunds.length} active freezes` : 'Held balances', badge: frozenFunds.length || undefined, scrollTo: 'super-financial-frozen-funds' }]}
          alert={{ title: 'Admin commission withdrawals pending', body: pendingWithdrawalsCount ? `${pendingWithdrawalsCount} withdrawal request${pendingWithdrawalsCount === 1 ? '' : 's'} waiting for your decision.` : 'Review pending admin commission withdrawals.', to: '/admin/super-financial-dashboard?panel=pending-withdrawals' }}
          services={[{ label: 'State Performance', description: 'Revenue and commissions by state', badge: statePerformance.length || undefined, scrollTo: 'super-financial-state-performance' }, { label: 'Escalations', description: 'Support escalations needing finance action', scrollTo: 'super-financial-support-escalations' }, { label: 'History', description: 'Past withdrawal requests and decisions', badge: withdrawals.length || undefined, scrollTo: 'super-financial-withdrawals' }, { label: 'Calculator Fees', description: 'Rent calculator fee earnings', scrollTo: 'super-financial-calculator-fees' }]}
          servicesViewAll={{ scrollTo: 'super-financial-transactions' }}
        />
      {/* Keep this executive access banner copy and actions intact per product requirement. */}
      <section id="super-financial-overview" className="rounded-xl bg-white p-6 shadow">
        <div className="flex items-center justify-between">
          <div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => exportCsv('super-financial-transactions.csv', filteredTransactions)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Export Transactions
              </button>
              <button
                type="button"
                onClick={() => exportCsv('super-financial-state-performance.csv', filteredStatePerformance)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Export State Performance
              </button>
              <button
                type="button"
                onClick={() => navigate('/admin/super-financial-dashboard?panel=pending-withdrawals')}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Review Withdrawals Queue{pendingWithdrawalsCount > 0 ? ` (${pendingWithdrawalsCount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setShowPersonalWithdrawDialog(true)}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
              >
                Request Personal Withdrawal
              </button>
            </div>
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-emerald-800">
                  Withdrawal Access: Enabled. This role can request personal commission withdrawals and also review statewide withdrawal queues.
                </p>
                <button
                  type="button"
                  onClick={() => setShowPersonalWithdrawDialog(true)}
                  className="rounded-md border border-emerald-300 bg-white px-3 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  Request Withdrawal
                </button>
              </div>
            </div>
            {pendingWithdrawalsCount > 0 && (
              <div className="mt-3 rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-3 text-sm text-yellow-900">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>
                    You have <strong>{pendingWithdrawalsCount}</strong> pending admin withdrawal request{pendingWithdrawalsCount === 1 ? '' : 's'} ready for review.
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/admin/super-financial-dashboard?panel=pending-withdrawals')}
                    className="rounded-md border border-yellow-300 bg-white px-3 py-1 text-xs font-medium text-yellow-900 hover:bg-yellow-100"
                  >
                    Go to Queue
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="rounded-lg bg-blue-50 p-3">
            <FaShieldAlt className="h-6 w-6 text-blue-700" />
          </div>
        </div>
      </section>

      <section className="super-financial-kpi-section grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
        <article className="rounded-xl bg-white p-5 shadow">
          <p className="text-xs uppercase tracking-wide text-gray-500">Today Transactions</p>
          <p className="mt-2 text-2xl font-bold text-gray-900">{totals.todayCount}</p>
        </article>

        <article className="rounded-xl bg-white p-5 shadow">
          <p className="text-xs uppercase tracking-wide text-gray-500">Today Volume</p>
          <p className="mt-2 text-2xl font-bold text-gray-900">{currency(totals.todayAmount)}</p>
        </article>

        <article className="rounded-xl bg-white p-5 shadow">
          <p className="text-xs uppercase tracking-wide text-gray-500">7 Day Volume</p>
          <p className="mt-2 text-2xl font-bold text-gray-900">{currency(totals.weekAmount)}</p>
        </article>

        <article className="rounded-xl bg-white p-5 shadow">
          <p className="text-xs uppercase tracking-wide text-gray-500">Month Volume</p>
          <p className="mt-2 text-2xl font-bold text-gray-900">{currency(totals.monthAmount)}</p>
        </article>

        <article className="rounded-xl bg-white p-5 shadow">
          <p className="text-xs uppercase tracking-wide text-gray-500">Frozen Funds</p>
          <p className="mt-2 text-2xl font-bold text-red-700">{currency(totals.frozenAmount)}</p>
        </article>
      </section>

      <section className="super-financial-health-section rounded-xl border border-blue-100 bg-blue-50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Commission Health</p>
            <p className="mt-1 text-sm text-blue-800">Global payout pressure based on pending commissions vs withdrawn amounts.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${commissionHealth.chipClass}`}>
              {commissionHealth.label}
            </span>
            <button
              type="button"
              onClick={() =>
                exportCsv(
                  'commission-withdrawal-snapshot.csv',
                  filteredStatePerformance.map((row) => ({
                    state: row.assigned_state || 'Unknown',
                    pending_commissions: Number(row.pending_commissions || row.total_pending || 0),
                    total_withdrawn: Number(row.total_withdrawn || 0),
                    transaction_count: Number(row.total_commissions || row.transaction_count || 0),
                  }))
                )
              }
              className="rounded-lg border border-blue-300 bg-white px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              Export Withdrawal Snapshot
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
          <div className="rounded-lg bg-white p-3">
            <p className="text-xs text-gray-500">Pending Commissions</p>
            <p className="mt-1 font-semibold text-gray-900">{currency(commissionHealth.pendingTotal)}</p>
          </div>
          <div className="rounded-lg bg-white p-3">
            <p className="text-xs text-gray-500">Total Withdrawn</p>
            <p className="mt-1 font-semibold text-gray-900">{currency(commissionHealth.withdrawnTotal)}</p>
          </div>
        </div>
      </section>

      <section className="rounded-xl bg-white p-5 shadow">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">Executive Filters</h2>
          <FaSearch className="text-gray-500" />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <input
            type="text"
            value={filters.reference}
            onChange={(e) => setFilters((prev) => ({ ...prev, reference: e.target.value }))}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            placeholder="Filter by reference"
          />
          <select
            value={filters.txType}
            onChange={(e) => setFilters((prev) => ({ ...prev, txType: e.target.value }))}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="">All transaction types</option>
            <option value="rent_payment">Rent payment</option>
            <option value="wallet_funding">Wallet funding</option>
            <option value="tenant_subscription">Tenant subscription</option>
            <option value="landlord_subscription">Landlord subscription</option>
            <option value="landlord_listing">Landlord listing</option>
            <option value="property_unlock">Property unlock</option>
          </select>
          <input
            type="text"
            value={filters.state}
            onChange={(e) => setFilters((prev) => ({ ...prev, state: e.target.value }))}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            placeholder="Filter by state"
          />
          <input
            type="date"
            value={filters.fromDate}
            onChange={(e) => setFilters((prev) => ({ ...prev, fromDate: e.target.value }))}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={filters.toDate}
            onChange={(e) => setFilters((prev) => ({ ...prev, toDate: e.target.value }))}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
      </section>

      <section className="rounded-xl bg-white p-5 shadow">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">Monthly Trend Snapshot</h2>
          <FaChartLine className="text-gray-500" />
        </div>
        <div className="space-y-3">
          {monthlyTrend.length === 0 && <p className="text-sm text-gray-500">No monthly trend data yet</p>}
          {monthlyTrend.map((item, idx) => (
            <div key={`${item.label}-${idx}`} className="grid grid-cols-12 items-center gap-3">
              <p className="col-span-3 text-xs text-gray-600">{dateLabel(item.label)}</p>
              <div className="col-span-7 h-2 rounded bg-gray-100">
                <div
                  className="h-2 rounded bg-blue-600"
                  style={{ width: `${item.widthPct}%` }}
                />
              </div>
              <p className="col-span-2 text-right text-xs font-medium text-gray-700">{currency(item.amount)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <article id="super-financial-transactions" className="rounded-xl bg-white p-5 shadow">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">Recent Transactions</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => exportCsv('super-financial-transactions.csv', filteredTransactions)}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <FaDownload />
                Export CSV
              </button>
              <FaMoneyBillWave className="text-gray-500" />
            </div>
          </div>
          <p className="mb-3 text-xs text-gray-500">Showing {filteredTransactions.length} transactions</p>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-gray-600">
                  <th className="py-2">Reference</th>
                  <th className="py-2">Type</th>
                  <th className="py-2">Amount</th>
                  <th className="py-2">Wallet Credit</th>
                  <th className="py-2">Date</th>
                  <th className="py-2">Document</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.length === 0 && (
                  <tr>
                    <td className="py-3 text-gray-500" colSpan={5}>No transactions yet</td>
                  </tr>
                )}
                {filteredTransactions.map((tx) => (
                  <tr className="border-b" key={tx.id || tx.reference}>
                    <td className="py-2 font-medium text-gray-800">{tx.reference || tx.id}</td>
                    <td className="py-2 text-gray-600">{tx.payment_type || tx.type || 'N/A'}</td>
                    <td className="py-2 text-gray-800">{currency(tx.amount)}</td>
                    <td className="py-2 text-gray-700">
                      <div className="font-semibold">{currency(tx.wallet_credit_amount || 0)}</div>
                      {(Number(tx.wallet_pending_amount || 0) > 0 || Number(tx.wallet_cleared_amount || 0) > 0) && (
                        <div className="text-xs text-gray-500">
                          P: {currency(tx.wallet_pending_amount || 0)} / C: {currency(tx.wallet_cleared_amount || 0)}
                        </div>
                      )}
                    </td>
                    <td className="py-2 text-gray-600">{dateLabel(tx.created_at || tx.date)}</td>
                    <td className="py-2">
                      {tx.id && ['completed', 'refunded'].includes(String(tx.payment_status || tx.status || 'completed').toLowerCase()) ? (
                        <button
                          type="button"
                          onClick={() => setDocModal({ open: true, kind: 'payment', recordId: tx.id })}
                          className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                        >
                          View Receipt
                        </button>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        <article id="super-financial-state-performance" className="rounded-xl bg-white p-5 shadow">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">State Financial Performance</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => exportCsv('super-financial-state-performance.csv', filteredStatePerformance)}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <FaDownload />
                Export CSV
              </button>
              <FaUsers className="text-gray-500" />
            </div>
          </div>
          <p className="mb-3 text-xs text-gray-500">Showing {filteredStatePerformance.length} state entries</p>
          <div className="space-y-3">
            {filteredStatePerformance.length === 0 && <p className="text-sm text-gray-500">No state performance data yet</p>}
            {filteredStatePerformance.slice(0, 10).map((state, idx) => (
              <div key={`${state.assigned_state || 'state'}-${idx}`} className="rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-gray-900">{state.assigned_state || 'Unknown State'}</p>
                  <p className="text-sm font-semibold text-blue-700">{currency(state.pending_commissions || state.total_pending || 0)}</p>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-gray-600">
                  <span>Transactions: {Number(state.total_commissions || state.transaction_count || 0)}</span>
                  <span>Withdrawn: {currency(state.total_withdrawn || 0)}</span>
                </div>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section id="super-financial-support-escalations">
        <DepartmentSupportEscalations department="finance" title="Finance Support Escalations" />
      </section>

      <section id="super-financial-pending-withdrawals" className="rounded-xl bg-white p-5 shadow">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Pending Admin Commission Withdrawals</h2>
            <p className="text-sm text-gray-500">Review requests from admins and initiate payout approval or rejection.</p>
          </div>
          <button
            type="button"
            onClick={fetchPendingWithdrawals}
            className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Refresh
          </button>
        </div>

        {pendingWithdrawalsError ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {pendingWithdrawalsError}
          </div>
        ) : null}

        {pendingWithdrawalsLoading ? (
          <div className="py-10 text-center text-sm text-gray-500">Loading pending withdrawals…</div>
        ) : pendingWithdrawals.length === 0 ? (
          <div className="py-10 text-center text-sm text-gray-500">No pending admin withdrawals found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Date</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Admin</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Amount</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Bank</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Account</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Status</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {pendingWithdrawals.map((withdrawal) => {
                  const isLoading = actionLoadingIds.includes(withdrawal.id);
                  return (
                    <tr key={withdrawal.id}>
                      <td className="px-4 py-3 text-gray-600">{dateLabel(withdrawal.requested_at)}</td>
                      <td className="px-4 py-3 text-gray-700">
                        <div className="font-semibold">{withdrawal.admin_name || 'Admin'}</div>
                        <div className="text-xs text-gray-500">{withdrawal.admin_email || ''}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-gray-900">{currency(withdrawal.amount)}</td>
                      <td className="px-4 py-3 text-gray-600">{withdrawal.bank_name}</td>
                      <td className="px-4 py-3 text-gray-600">{withdrawal.account_number}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${
                          withdrawal.status === 'pending'
                            ? 'bg-yellow-100 text-yellow-800'
                            : withdrawal.status === 'approved'
                            ? 'bg-blue-100 text-blue-800'
                            : withdrawal.status === 'processed'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-gray-100 text-gray-700'
                        }`}>
                          {withdrawal.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => openWithdrawalDecision(withdrawal, 'approve')}
                            className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                          >
                            {isLoading ? 'Processing…' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => openWithdrawalDecision(withdrawal, 'reject')}
                            className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {isLoading ? 'Processing…' : 'Reject'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-5 rounded-lg border border-gray-200 bg-gray-50 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900">Recent Withdrawal Decisions</h3>
            <span className="rounded-full bg-white px-2 py-0.5 text-xs text-gray-600">
              {recentWithdrawalDecisions.length}
            </span>
          </div>
          {recentWithdrawalDecisions.length === 0 ? (
            <p className="text-sm text-gray-500">No withdrawal decisions recorded yet.</p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              {recentWithdrawalDecisions.slice(0, 8).map((decision) => (
                <article key={decision.id} className="rounded-lg bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-gray-900">
                        {decision.requester_name || decision.requester_email || `Admin #${decision.admin_id}`}
                      </p>
                      <p className="text-xs text-gray-500">
                        {new Date(decision.created_at).toLocaleString()}
                      </p>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      decision.event_type === 'withdrawal_approved'
                        ? 'bg-green-100 text-green-700'
                        : 'bg-red-100 text-red-700'
                    }`}>
                      {decision.event_type.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-gray-500">
                    By {decision.actor_name || decision.reviewer_name || 'Finance reviewer'}
                  </p>
                  {decision.note ? (
                    <p className="mt-1 text-xs text-gray-600">{decision.note}</p>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <section id="super-financial-withdrawals" className="rounded-xl bg-white p-5 shadow">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">Personal Withdrawal History</h2>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const csvContent = "data:text/csv;charset=utf-8," 
                  + "Date,Amount,Bank,Account Number,Status\n"
                  + withdrawals.map(w => 
                      `${dateLabel(w.requested_at)},${w.amount},${w.bank_name},${w.account_number},${w.status}`
                    ).join("\n");
                const encodedUri = encodeURI(csvContent);
                const link = document.createElement("a");
                link.setAttribute("href", encodedUri);
                link.setAttribute("download", "withdrawals.csv");
                document.body.appendChild(link);
                link.click();
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              <FaDownload />
              Export CSV
            </button>
            <FaMoneyBillWave className="text-gray-500" />
          </div>
        </div>
        <p className="mb-3 text-xs text-gray-500">Showing {withdrawals.length} personal withdrawal requests</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-gray-600">
                <th className="py-2">Date</th>
                <th className="py-2">Amount</th>
                <th className="py-2">Bank</th>
                <th className="py-2">Account Number</th>
                <th className="py-2">Status</th>
                <th className="py-2">Processed</th>
                <th className="py-2">Failure Reason</th>
                <th className="py-2">Document</th>
              </tr>
            </thead>
            <tbody>
              {withdrawals.length === 0 && (
                <tr>
                  <td className="py-3 text-gray-500" colSpan={7}>No withdrawal requests yet</td>                </tr>
              )}
              {withdrawals.map((withdrawal) => (
                <tr className="border-b" key={withdrawal.id}>
                  <td className="py-2 text-gray-800">{dateLabel(withdrawal.requested_at)}</td>
                  <td className="py-2 font-medium text-gray-800">{currency(withdrawal.amount)}</td>
                  <td className="py-2 text-gray-600">{withdrawal.bank_name}</td>
                  <td className="py-2 font-mono text-gray-600">{maskAccount(withdrawal.account_number)}</td>
                  <td className="py-2">
                    <span className={`inline-flex rounded-full px-2 text-xs font-semibold leading-5 ${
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
                  <td className="py-2 text-gray-600">{withdrawal.processed_at ? dateLabel(withdrawal.processed_at) : 'Pending'}</td>
                  <td className="py-2 text-xs text-red-600">{withdrawal.payout_failed_reason || '-'}</td>
                  <td className="py-2">
                    {['completed', 'processed', 'failed', 'reversed', 'rejected'].includes(String(withdrawal.status || '').toLowerCase()) ? (
                      <button
                        type="button"
                        onClick={() => setDocModal({ open: true, kind: 'admin-payout', recordId: withdrawal.id })}
                        className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                      >
                        Payout Receipt
                      </button>
                    ) : (
                      <span className="text-xs text-gray-400">Pending</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="super-financial-frozen-funds" className="rounded-xl bg-white p-5 shadow">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">Active Frozen Funds</h2>
          <FaExclamationTriangle className="text-red-500" />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {frozenFunds.length === 0 && <p className="text-sm text-gray-500">No active frozen balances</p>}
          {frozenFunds.map((fund) => (
            <div className="rounded-lg border border-red-100 bg-red-50 p-3" key={fund.id || `${fund.user_id}-${fund.created_at}`}>
              <p className="text-sm font-semibold text-gray-900">User #{fund.user_id}</p>
              <p className="mt-1 text-sm text-red-700">{currency(fund.amount)}</p>
              <p className="mt-1 text-xs text-gray-600">Reason: {fund.reason || 'N/A'}</p>
              <p className="mt-1 text-xs text-gray-500">{dateLabel(fund.created_at)}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="super-financial-calculator-fees" className="mt-6">
        <RentCalculatorFeesAdmin />
      </section>

      <section className="rounded-xl border border-blue-100 bg-blue-50 p-4">
        <div className="flex items-center gap-2 text-blue-800">
          <FaChartLine />
          <p className="text-sm font-semibold">Super financial controls</p>
        </div>
        <p className="mt-1 text-sm text-blue-700">
          Use this dashboard for nationwide finance monitoring and open the state dashboard only for state-bounded operations.
        </p>
      </section>

      {withdrawalDecision.open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-lg rounded-xl border border-gray-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold text-gray-900">
                  {withdrawalDecision.action === 'approve'
                    ? 'Approve withdrawal'
                    : 'Reject withdrawal'}
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                  {withdrawalDecision.withdrawal?.admin_name || 'Admin'} - {currency(withdrawalDecision.withdrawal?.amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={closeWithdrawalDecision}
                className="rounded-lg px-2 py-1 text-sm text-gray-500 hover:bg-gray-100"
              >
                Close
              </button>
            </div>

            <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
              <p>{withdrawalDecision.withdrawal?.bank_name || 'Bank unavailable'}</p>
              <p>
                {withdrawalDecision.withdrawal?.account_name || 'Account name unavailable'} - {withdrawalDecision.withdrawal?.account_number || 'No account number'}
              </p>
            </div>

            <label className="mt-5 block text-sm font-medium text-gray-700">
              {withdrawalDecision.action === 'approve'
                ? 'Approval note'
                : 'Rejection reason'}
            </label>
            <textarea
              className="mt-2 h-32 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              placeholder={
                withdrawalDecision.action === 'approve'
                  ? 'Note for this payout approval'
                  : 'Explain why this withdrawal is being rejected'
              }
              value={withdrawalDecision.note}
              onChange={(event) =>
                setWithdrawalDecision((prev) => ({ ...prev, note: event.target.value }))
              }
            />
            {withdrawalDecision.action === 'reject' ? (
              <p className="mt-2 text-xs text-gray-500">
                This reason is required and funds will only be returned if the request is still pending.
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeWithdrawalDecision}
                disabled={actionLoadingIds.includes(withdrawalDecision.withdrawal?.id)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitWithdrawalDecision}
                disabled={actionLoadingIds.includes(withdrawalDecision.withdrawal?.id)}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-60 ${
                  withdrawalDecision.action === 'approve'
                    ? 'bg-green-600 hover:bg-green-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {actionLoadingIds.includes(withdrawalDecision.withdrawal?.id)
                  ? 'Processing...'
                  : withdrawalDecision.action === 'approve'
                    ? 'Approve payout'
                    : 'Reject withdrawal'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <FinancialReceiptModal
        open={docModal.open}
        kind={docModal.kind}
        recordId={docModal.recordId}
        onClose={() => setDocModal({ open: false, kind: null, recordId: null })}
      />
      <AdminWithdrawalModal
        isOpen={showPersonalWithdrawDialog}
        onClose={() => setShowPersonalWithdrawDialog(false)}
        onSubmit={submitPersonalWithdrawal}
        isLoading={submittingPersonalWithdraw}
        confirmLabel="Submit Withdrawal Request"
      />
            </div>
      </div>
    </div>
  );
};

export default SuperFinancialAdminDashboard;
