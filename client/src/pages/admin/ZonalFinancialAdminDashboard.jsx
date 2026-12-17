import DashboardKit from '../../components/common/DashboardKit';
import { byDateDesc, categoryChart, fmtCount, recentActivity, shortcutCards, statusChart } from '../../components/common/dashboardOverview';
import React, { useState, useEffect, useCallback } from 'react';
import { FaSyncAlt, FaDownload } from "react-icons/fa";
import api from '../../services/api';
import { toast } from 'react-toastify';
import { useAuth } from '../../hooks/useAuth';
import AdminWithdrawalModal from '../../components/admin/AdminWithdrawalModal';
import FinancialReceiptModal from '../../components/common/FinancialReceiptModal';
import RentCalculatorFeesAdmin from '../../components/admin/RentCalculatorFeesAdmin';

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 2 }).format(Number(value || 0));

const formatDate = (value) => {
  if (!value) return '-';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
};

const ZonalFinancialAdminDashboard = () => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [withdrawable, setWithdrawable] = useState({ withdrawable_amount: 0, total_earned: 0 });
  const [withdrawals, setWithdrawals] = useState([]);
  const [overview, setOverview] = useState(null);
  const [showWithdrawDialog, setShowWithdrawDialog] = useState(false);
  const [docModal, setDocModal] = useState({ open: false, kind: null, recordId: null });
  const [submittingWithdrawal, setSubmittingWithdrawal] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [withdrawableRes, withdrawalsRes, overviewRes] = await Promise.all([
        api.get('/financial-admin/commissions/withdrawable'),
        api.get('/financial-admin/withdrawals/history'),
        api.get('/zonal-financial-admin/overview'),
      ]);
      setWithdrawable(withdrawableRes.data?.data || { withdrawable_amount: 0, total_earned: 0 });
      setWithdrawals(withdrawalsRes.data?.data || []);
      setOverview(overviewRes.data?.data || null);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to load zonal finance dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const withdrawalTotal = withdrawals.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const pendingCount = withdrawals.filter((item) => String(item.status || '').toLowerCase() === 'pending').length;

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-emerald-100/40 p-6">
      <div className="mx-auto max-w-6xl space-y-6">
<DashboardKit
          title="Zonal Financial Admin"
          subtitle="Zone revenue, commissions and withdrawal requests in your zone."
          heroStats={[
            { label: 'Zone Revenue', value: formatCurrency(overview?.totalRevenue || 0), detail: 'completed payments' },
            { label: 'Completed Payments', value: fmtCount(overview?.completedPayments), detail: 'in your zone' },
            { label: 'Pending Withdrawals', value: fmtCount(overview?.withdrawals?.pending ?? pendingCount), detail: 'awaiting decision' },
          ]}
          statCards={[
            { label: 'Total Earned', value: formatCurrency(withdrawable.total_earned), detail: 'commission earnings', scrollTo: 'zonal-finance-withdrawals' },
            { label: 'Withdrawal Requests', value: fmtCount(withdrawals.length), detail: `${fmtCount(pendingCount)} pending`, scrollTo: 'zonal-finance-withdrawals' },
            { label: 'Zone Revenue', value: formatCurrency(overview?.totalRevenue || 0), detail: 'completed payments', scrollTo: 'zonal-finance-zone-overview' },
            { label: 'Completed Payments', value: fmtCount(overview?.completedPayments), detail: 'in your zone', scrollTo: 'zonal-finance-zone-overview' },
            { label: 'Pending Withdrawals', value: fmtCount(overview?.withdrawals?.pending ?? pendingCount), detail: 'awaiting decision', scrollTo: 'zonal-finance-withdrawals' },
            { label: 'Paid Out', value: formatCurrency(overview?.withdrawals?.paidOut || 0), detail: 'commission payouts', scrollTo: 'zonal-finance-withdrawals' },
            { label: 'Total Requested', value: formatCurrency(withdrawalTotal), detail: 'all withdrawal requests', scrollTo: 'zonal-finance-withdrawals' },
            ...shortcutCards([
              { label: 'Calculator Fees', description: 'Rent calculator fee earnings in your zone', scrollTo: 'zonal-finance-calculator-fees' },
              { label: 'Withdrawal History', description: 'Past withdrawal requests', badge: withdrawals.length, scrollTo: 'zonal-finance-withdrawals' },
            ]),
          ]}
          chart={overview?.stateBreakdown?.length
            ? categoryChart('Revenue by state', overview.stateBreakdown.map((row) => ({ label: row.state_name, value: row.revenue })),
              'Zone revenue per state', { currency: true, formatValue: (v) => formatCurrency(v) })
            : statusChart('Withdrawals by status', withdrawals, (w) => w.status,
              [['Pending', ['pending']], ['Completed', ['completed', 'processed']], ['Rejected', ['rejected']], ['Failed', ['failed', 'reversed']]],
              'Real withdrawal requests')}
          activity={recentActivity(
            byDateDesc(withdrawals, (w) => w.requested_at || w.created_at).map((w) => ({
              type: 'payment',
              title: `Withdrawal ${formatCurrency(w.amount)}`,
              detail: [w.bank_name, String(w.status || 'pending')].filter(Boolean).join(' · '),
              date: w.requested_at || w.created_at,
            })),
            { label: 'View all', scrollTo: 'zonal-finance-withdrawals' },
          )}
          scope={user?.assigned_zone ? `${user.assigned_zone} Zone` : ""}
          actions={[{ label: 'Overview', detail: 'Zone finance summary', scrollTo: 'zonal-finance-zone-overview' }, { label: 'Withdraw', detail: 'Request payout', onClick: () => setShowWithdrawDialog(true) }, { label: 'History', detail: pendingCount ? `${pendingCount} pending` : `${withdrawals.length} requests`, badge: pendingCount || undefined, scrollTo: 'zonal-finance-withdrawals' }, { label: 'Refresh', detail: 'Reload finance data', onClick: load }]}
          alert={{ title: 'Withdrawal requests to review', body: pendingCount ? `${pendingCount} withdrawal request${pendingCount === 1 ? '' : 's'} pending in your zone.` : 'Review pending withdrawal requests in your zone.', scrollTo: 'zonal-finance-withdrawals' }}
          services={[{ label: 'Refresh', description: 'Reload finance data', onClick: load }]}
          balance={{ label: 'Withdrawable Balance', value: formatCurrency(withdrawable.withdrawable_amount), cta: { label: 'Withdraw', onClick: () => setShowWithdrawDialog(true) }, breakdown: { scrollTo: 'zonal-finance-withdrawals' } }}
        />
        {loading ? (
          <div className="rounded-lg bg-white p-8 text-center text-sm text-gray-500">Loading finance data…</div>
        ) : (
          <>
            {overview && (
              <div id="zonal-finance-zone-overview" className="fin-admin-reports-section rounded-lg bg-white p-6 shadow">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-gray-900">Zone Finance Overview</h2>
                  <button type="button" onClick={load} className="inline-flex items-center gap-2 rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                    <FaSyncAlt /> Refresh
                  </button>
                </div>
                {overview.stateBreakdown?.length > 0 && (
                  <div className="mt-6 overflow-x-auto">
                    <h3 className="mb-2 text-sm font-semibold text-gray-700">State Breakdown</h3>
                    <table className="min-w-full divide-y divide-gray-200 text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-3 text-left font-medium text-gray-600">State</th>
                          <th className="px-4 py-3 text-right font-medium text-gray-600">Revenue</th>
                          <th className="px-4 py-3 text-right font-medium text-gray-600">Payments</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {overview.stateBreakdown.map((row) => (
                          <tr key={row.state_name}>
                            <td className="px-4 py-3 text-gray-700">{row.state_name}</td>
                            <td className="px-4 py-3 text-right text-gray-900">{formatCurrency(row.revenue)}</td>
                            <td className="px-4 py-3 text-right text-gray-700">{row.payments}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div id="zonal-finance-withdrawals" className="fin-admin-reports-section rounded-lg bg-white p-6 shadow">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Withdrawal History</h2>
                  <p className="text-sm text-gray-500">Total requested: {formatCurrency(withdrawalTotal)}</p>
                </div>
                <FaDownload className="text-gray-400" />
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left font-medium text-gray-600">Date</th>
                      <th className="px-4 py-3 text-left font-medium text-gray-600">Amount</th>
                      <th className="px-4 py-3 text-left font-medium text-gray-600">Bank</th>
                      <th className="px-4 py-3 text-left font-medium text-gray-600">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {withdrawals.length === 0 ? (
                      <tr><td colSpan="4" className="px-4 py-8 text-center text-gray-500">No withdrawal requests yet.</td></tr>
                    ) : withdrawals.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-3 text-gray-600">{formatDate(w.requested_at || w.created_at)}</td>
                        <td className="px-4 py-3 font-semibold text-gray-900">{formatCurrency(w.amount)}</td>
                        <td className="px-4 py-3 text-gray-600">{w.bank_name || '-'}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold capitalize text-gray-700">{w.status || 'pending'}</span>
                            {['completed', 'processed', 'failed', 'reversed', 'rejected'].includes(String(w.status || '').toLowerCase()) && (
                              <button
                                type="button"
                                onClick={() => setDocModal({ open: true, kind: 'admin-payout', recordId: w.id })}
                                className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                              >
                                Payout Receipt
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

            <div id="zonal-finance-calculator-fees" className="mt-4">
              <RentCalculatorFeesAdmin />
            </div>
          </>
        )}
      </div>

      <FinancialReceiptModal
        open={docModal.open}
        kind={docModal.kind}
        recordId={docModal.recordId}
        onClose={() => setDocModal({ open: false, kind: null, recordId: null })}
      />
      <AdminWithdrawalModal
        isOpen={showWithdrawDialog}
        onClose={() => setShowWithdrawDialog(false)}
        isLoading={submittingWithdrawal}
        confirmLabel="Submit Withdrawal Request"
        onSubmit={async (formData) => {
          setSubmittingWithdrawal(true);
          try {
            await api.post('/financial-admin/withdraw/request', {
              amount: parseFloat(formData.amount),
              bank_name: String(formData.bank_name || '').trim(),
              bank_code: String(formData.bank_code || '').trim(),
              account_number: String(formData.account_number || '').trim(),
              account_name: String(formData.account_name || '').trim(),
            });
            toast.success('Withdrawal request submitted');
            setShowWithdrawDialog(false);
            load();
          } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to submit withdrawal request');
          } finally {
            setSubmittingWithdrawal(false);
          }
        }}
      />
    </div>
  );
};

export default ZonalFinancialAdminDashboard;
