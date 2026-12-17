import DashboardKit from '../../components/common/DashboardKit';
import { byDateDesc, fmtCount, recentActivity, shortcutCards, statusChart } from '../../components/common/dashboardOverview';
import TransportWorkspace from '../../components/admin/TransportWorkspace';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FaCalendarAlt, FaChartLine, FaCheckCircle, FaClipboardList, FaExclamationTriangle, FaMoneyBillWave, FaSprayCan, FaUsers } from "react-icons/fa";
import { toast } from 'react-toastify';
import api from '../../services/api';
import FumigationCleaningAdmin from '../../components/fumigation/FumigationCleaningAdmin';
import DepartmentSupportEscalations from '../../components/admin/DepartmentSupportEscalations';


const formatCurrency = (value) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-NG');
};

const statusClass = (status) => {
  if (status === 'completed') return 'bg-green-100 text-green-700';
  if (status === 'cancelled') return 'bg-red-100 text-red-700';
  if (['in_progress', 'scheduled', 'confirmed'].includes(status)) {
    return 'bg-blue-100 text-blue-700';
  }
  return 'bg-amber-100 text-amber-700';
};

const SuperFumigationAdminDashboard = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(
    () => new URLSearchParams(location.search).get('tab') || 'overview'
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState({});
  const [bookings, setBookings] = useState([]);
  const [providers, setProviders] = useState([]);

  const loadData = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);

    try {
      const [statsRes, bookingsRes, providersRes] = await Promise.all([
        api.get('/fumigation-cleaning/admin/stats'),
        api.get('/fumigation-cleaning/admin/bookings'),
        api.get('/fumigation-cleaning/admin/providers'),
      ]);

      setStats(statsRes.data?.data || {});
      setBookings(Array.isArray(bookingsRes.data?.data) ? bookingsRes.data.data : []);
      setProviders(Array.isArray(providersRes.data?.data) ? providersRes.data.data : []);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to load national fumigation data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const tabFromUrl = new URLSearchParams(location.search).get('tab');
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if ((params.get('tab') || 'overview') !== activeTab) {
      params.set('tab', activeTab);
      navigate({ search: params.toString() }, { replace: true });
    }
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const operations = useMemo(() => {
    const activeStatuses = new Set(['confirmed', 'scheduled', 'in_progress']);
    return {
      pending: bookings.filter((booking) => booking.booking_status === 'pending').length,
      active: bookings.filter((booking) => activeStatuses.has(booking.booking_status)).length,
      completed: bookings.filter((booking) => booking.booking_status === 'completed').length,
      cancelled: bookings.filter((booking) => booking.booking_status === 'cancelled').length,
    };
  }, [bookings]);

  return (
    <div className="space-y-6">
<DashboardKit
          activeValue={activeTab}
          title="Super Fumigation"
          subtitle="Fumigation and cleaning operations across every state and LGA."
          heroStats={[
            { label: 'Bookings', value: fmtCount(stats.total_bookings ?? bookings.length), detail: 'national total' },
            { label: 'Pending', value: fmtCount(operations.pending), detail: 'awaiting action' },
            { label: 'Providers', value: fmtCount(stats.active_providers ?? providers.length), detail: 'active providers' },
          ]}
          statCards={[
            { label: 'Total Bookings', value: fmtCount(stats.total_bookings ?? bookings.length), detail: 'national bookings', onClick: () => setActiveTab('operations') },
            { label: 'Revenue', value: formatCurrency(stats.total_revenue), detail: 'completed bookings', onClick: () => setActiveTab('operations') },
            { label: 'Active Providers', value: fmtCount(stats.active_providers ?? providers.length), detail: 'service providers', onClick: () => setActiveTab('operations') },
            { label: 'Completion Rate', value: `${Number(stats.completion_rate) || 0}%`, detail: 'of bookings completed', onClick: () => setActiveTab('operations') },
            { label: 'Awaiting Action', value: fmtCount(operations.pending), detail: 'pending bookings', onClick: () => setActiveTab('operations') },
            { label: 'Active Operations', value: fmtCount(operations.active), detail: 'confirmed or in progress', onClick: () => setActiveTab('operations') },
            { label: 'Completed', value: fmtCount(operations.completed), detail: 'finished jobs', onClick: () => setActiveTab('operations') },
            { label: 'Cancelled', value: fmtCount(operations.cancelled), detail: 'cancelled bookings', onClick: () => setActiveTab('operations') },
            ...shortcutCards([
              { label: 'Operations Console', description: 'Assign providers and update bookings', badge: bookings.length, onClick: () => setActiveTab('operations') },
              { label: 'Escalations', description: 'Fumigation support escalations', onClick: () => setActiveTab('escalations') },
            ]),
          ]}
          chart={statusChart('Bookings by status', bookings, (b) => b.booking_status,
            [['Pending', ['pending']], ['Confirmed', ['confirmed']], ['Scheduled', ['scheduled']],
             ['In Progress', ['in_progress']], ['Completed', ['completed']], ['Cancelled', ['cancelled']]],
            'Real national bookings')}
          activity={recentActivity(
            byDateDesc(bookings, (b) => b.created_at || b.booking_date).map((b) => ({
              type: 'application',
              title: b.service_name || b.booking_reference || `Booking #${b.id}`,
              detail: [b.property_address, String(b.booking_status || '').replace(/_/g, ' '), formatCurrency(b.total_price)].filter(Boolean).join(' · '),
              date: b.created_at || b.booking_date,
            })),
            { label: 'View all', onClick: () => setActiveTab('operations') },
          )}
          scope="National"
          actions={[{ label: 'Overview', detail: bookings.length ? `${bookings.length} bookings` : 'National summary', value: 'overview', onClick: () => setActiveTab('overview') }, { label: 'Operations', detail: operations.pending ? `${operations.pending} pending` : `${operations.active} active`, badge: operations.pending || undefined, value: 'operations', onClick: () => setActiveTab('operations') }, { label: 'Escalations', detail: 'Support escalations', value: 'escalations', onClick: () => setActiveTab('escalations') }, { label: 'Refresh', detail: providers.length ? `${providers.length} providers` : 'Reload data', onClick: () => loadData(true) }]}
          alert={{ title: 'Fumigation support escalations', body: operations.pending ? `${operations.pending} booking${operations.pending === 1 ? '' : 's'} pending. Review fumigation support escalations.` : 'Review fumigation support escalations.', onClick: () => setActiveTab('escalations') }}
          services={[{ label: 'Refresh', description: 'Reload national fumigation data', onClick: () => loadData(true) }]}
        />
              {activeTab === 'overview' && <TransportWorkspace service="fumigation" />}

      {activeTab === 'overview' && (
        <div className="space-y-6">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Loading national fumigation data...
            </div>
          ) : (
            <>
              <section className="super-fum-providers-section rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-5 py-4">
                  <h2 className="font-semibold text-slate-900">Provider coverage</h2>
                  <p className="text-xs text-slate-500">Active provider quality and completed-job visibility.</p>
                </div>
                <div className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
                  {providers.length === 0 ? (
                    <p className="text-sm text-slate-500">No active providers found.</p>
                  ) : providers.slice(0, 12).map((provider) => (
                    <div key={provider.id} className="rounded-lg border border-slate-200 p-4">
                      <p className="font-semibold text-slate-900">{provider.company_name || provider.full_name || `Provider ${provider.id}`}</p>
                      <div className="mt-2 flex justify-between text-xs text-slate-500">
                        <span>Rating: {Number(provider.avg_rating || provider.rating || 0).toFixed(1)}</span>
                        <span>Jobs: {provider.total_jobs_completed || 0}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {activeTab === 'operations' && (
        <section className="super-fum-operations-console rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white"><FaSprayCan /></div>
            <div>
              <h2 className="font-semibold text-slate-900">National operations console</h2>
              <p className="text-xs text-slate-500">Assign providers, update booking status and run compliance checks nationwide.</p>
            </div>
          </div>
          <FumigationCleaningAdmin
            hideOverviewStats
            title="National Fumigation Operations"
            subtitle="Manage fumigation and cleaning bookings across all states and LGAs."
            scopeLabel="National scope"
          />
        </section>
      )}

      {activeTab === 'escalations' && (
        <section className="super-fum-escalations-section rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600 text-white"><FaClipboardList /></div>
            <div>
              <h2 className="font-semibold text-slate-900">Fumigation support escalations</h2>
              <p className="text-xs text-slate-500">Department tickets escalated from fumigation and cleaning operations.</p>
            </div>
          </div>
          <DepartmentSupportEscalations department="fumigation" title="Fumigation Support Escalations" />
        </section>
      )}
    </div>
  );
};

export default SuperFumigationAdminDashboard;
