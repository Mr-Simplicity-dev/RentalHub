import DashboardKit from '../../components/common/DashboardKit';
import { byDateDesc, categoryChart, fmtCount, recentActivity, seriesChart, shortcutCards } from '../../components/common/dashboardOverview';
import TransportWorkspace from '../../components/admin/TransportWorkspace';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import {
  EmptyState,
  ErrorState,
  formatCurrency,
  formatDateTime,
  LoadingState,
  MetricCard,
  SectionCard,
  StatusPill,
} from '../../components/admin/TransportationAdminUi';
import CommissionWithdrawalBanner from '../../components/admin/CommissionWithdrawalBanner';
import DepartmentSupportEscalations from '../../components/admin/DepartmentSupportEscalations';
import TransportationFleetTracker from '../../components/admin/TransportationFleetTracker';


export default function TransportationAdminStateDashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(() => {
    return new URLSearchParams(location.search).get('tab') || 'overview';
  });
  const highlightedBookingId = new URLSearchParams(location.search).get('bookingId');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [actionKey, setActionKey] = useState('');
  const [dashboard, setDashboard] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [services, setServices] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [jurisdiction, setJurisdiction] = useState([]);
  const [analytics, setAnalytics] = useState(null);

  const loadDashboard = useCallback(async () => {
    try { const response = await api.get('/transportation-admin/state-admin/dashboard'); setDashboard(response.data?.data || null); }
    catch (e) { console.error('Failed to load dashboard:', e); }
  }, []);

  const loadBookings = useCallback(async () => {
    try { const response = await api.get('/transportation-admin/state-admin/bookings', { params: { limit: 12 } }); setBookings(response.data?.data?.bookings || []); }
    catch (e) { console.error('Failed to load bookings:', e); }
  }, []);

  const loadServices = useCallback(async () => {
    try { const response = await api.get('/transportation-admin/state-admin/services', { params: { limit: 12 } }); setServices(response.data?.data?.services || []); }
    catch (e) { console.error('Failed to load services:', e); }
  }, []);

  const loadAlerts = useCallback(async () => {
    try { const response = await api.get('/transportation-admin/state-admin/alerts', { params: { limit: 12, is_resolved: false } }); setAlerts(response.data?.data?.alerts || []); }
    catch (e) { console.error('Failed to load alerts:', e); }
  }, []);

  const loadJurisdiction = useCallback(async () => {
    try { const response = await api.get('/transportation-admin/state-admin/jurisdiction'); setJurisdiction(response.data?.data?.jurisdiction || []); }
    catch (e) { console.error('Failed to load jurisdiction:', e); }
  }, []);

  const loadAnalytics = useCallback(async () => {
    try { const response = await api.get('/transportation-admin/state-admin/analytics'); setAnalytics(response.data?.data || null); }
    catch (e) { console.error('Failed to load analytics:', e); }
  }, []);

  const loadPage = useCallback(async (showRefresh = false) => {
    if (showRefresh) setRefreshing(true); else setLoading(true);
    setError('');

    await Promise.all([
      loadDashboard(),
      loadBookings(),
      loadServices(),
      loadAlerts(),
      loadJurisdiction(),
      loadAnalytics(),
    ]);

    setLoading(false);
    setRefreshing(false);
  }, [loadAlerts, loadAnalytics, loadBookings, loadDashboard, loadJurisdiction, loadServices]);

  useEffect(() => {
    loadPage();
  }, [loadPage]);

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

  const resolveAlert = async (alertId) => {
    try {
      setActionKey(`alert-${alertId}`);
      await api.patch(`/transportation-admin/state-admin/alerts/${alertId}/resolve`, {
        resolution_notes: 'Resolved from state transportation monitoring console',
      });
      toast.success('Alert resolved');
      await Promise.all([loadAlerts(), loadDashboard()]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to resolve alert');
    } finally {
      setActionKey('');
    }
  };

  if (loading) {
    return <LoadingState label="Loading state transportation dashboard..." />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => loadPage()} />;
  }

  const stats = dashboard?.statistics || {};
  const scopeLabel = dashboard?.jurisdiction
    ? [dashboard.jurisdiction.state, dashboard.jurisdiction.city].filter(Boolean).join(' / ')
    : 'Assigned state scope';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-teal-100/40 p-6">
      <div className="mx-auto max-w-7xl">
<DashboardKit
          activeValue={activeTab}
          title="State Transportation"
          subtitle="Move bookings, services and alerts inside your state jurisdiction."
          heroStats={[
            { label: 'Bookings (30 days)', value: fmtCount(stats.total_bookings), detail: 'in your state' },
            { label: 'Revenue', value: formatCurrency(stats.total_revenue), detail: 'completed payments' },
            { label: 'Unresolved Alerts', value: fmtCount(alerts.length), detail: 'need review' },
          ]}
          statCards={[
            { label: 'Bookings (30 days)', value: fmtCount(stats.total_bookings), detail: 'in your state', onClick: () => setActiveTab('bookings') },
            { label: 'Revenue', value: formatCurrency(stats.total_revenue), detail: 'completed payments', onClick: () => setActiveTab('analytics') },
            { label: 'Unique Tenants', value: fmtCount(stats.unique_tenants), detail: 'using transportation', onClick: () => setActiveTab('analytics') },
            { label: 'Unresolved Alerts', value: fmtCount(alerts.length), detail: 'need review', onClick: () => setActiveTab('alerts') },
            { label: 'Recent Bookings', value: fmtCount(bookings.length), detail: 'latest loaded', onClick: () => setActiveTab('bookings') },
            { label: 'Services', value: fmtCount(services.length), detail: 'transport services', onClick: () => setActiveTab('services') },
            { label: 'Jurisdiction Areas', value: fmtCount(jurisdiction.length), detail: 'areas you cover', onClick: () => setActiveTab('jurisdiction') },
            ...shortcutCards([
              { label: 'Live Tracking', description: 'Vehicles on the move', onClick: () => setActiveTab('tracking') },
              { label: 'Escalations', description: 'Support escalations for transport cases', onClick: () => setActiveTab('support-escalations') },
              { label: 'Analytics', description: 'Bookings, revenue and tenant trends', badge: analytics?.revenue_trends?.length, onClick: () => setActiveTab('analytics') },
            ]),
          ]}
          chart={analytics?.revenue_trends?.length
            ? seriesChart('Revenue Trend', analytics.revenue_trends, (d) => formatDateTime(d.date), (d) => d.daily_revenue,
              { subtitle: 'Completed transportation revenue in your state', currency: true, formatValue: (v) => formatCurrency(v) })
            : categoryChart('Service Activity', (dashboard?.service_analytics || []).map((x) => ({ label: x.service_name, value: x.booking_count })), 'Bookings by service')}
          activity={recentActivity(
            byDateDesc(dashboard?.recent_bookings || bookings, (b) => b.created_at).map((b) => ({
              type: 'application',
              title: `${b.tenant_name || 'Tenant'} · ${b.property_title || 'Property'}`,
              detail: [b.property_city, b.service_name, formatCurrency(b.total_price)].filter(Boolean).join(' · '),
              date: b.created_at,
            })),
            { label: 'View all', onClick: () => setActiveTab('bookings') },
          )}
          scope={scopeLabel || ""}
          actions={[{ label: 'Overview', detail: stats.total_bookings ? `${stats.total_bookings} bookings (30 days)` : 'Your state at a glance', value: 'overview', onClick: () => setActiveTab('overview') }, { label: 'Live Tracking', detail: 'Vehicles on the move', value: 'tracking', onClick: () => setActiveTab('tracking') }, { label: 'Bookings', detail: bookings.length ? `${bookings.length} recent` : 'Move bookings', badge: bookings.length || undefined, value: 'bookings', onClick: () => setActiveTab('bookings') }, { label: 'Services', detail: services.length ? `${services.length} services` : 'Transport services', badge: services.length || undefined, value: 'services', onClick: () => setActiveTab('services') }]}
          alert={{ title: 'Transportation alerts in your state', body: alerts.length ? `${alerts.length} unresolved alert${alerts.length === 1 ? '' : 's'} need review.` : 'Review transportation alerts in your state.', onClick: () => setActiveTab('alerts') }}
          services={[{ label: 'Refresh', description: 'Reload transportation data', onClick: () => loadPage(true) }]}
          servicesViewAll={{ onClick: () => setActiveTab('bookings') }}
        />
                <div className="space-y-6">
      {activeTab === 'overview' && <TransportWorkspace />}

      {/* Commission Withdrawal Banner */}
      <div className="mb-6">
        <CommissionWithdrawalBanner />
      </div>

      {activeTab === 'overview' ? (
        <div className="state-trans-overview-section space-y-6">
          <div className="grid gap-6 xl:grid-cols-[1.1fr,0.9fr]">
            <SectionCard
              title="State service activity"
              description="Providers that are currently generating transportation movement within your jurisdiction."
            >
              {dashboard?.service_analytics?.length ? (
                <div className="space-y-3">
                  {dashboard.service_analytics.slice(0, 6).map((service) => (
                    <div key={`${service.service_name}-${service.service_type}`} className="rounded-2xl border border-slate-200 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-900">{service.service_name}</p>
                          <p className="text-sm text-slate-500">{service.service_type}</p>
                        </div>
                        <p className="text-sm font-semibold text-slate-900">{service.booking_count || 0} bookings</p>
                      </div>
                      <p className="mt-3 text-sm text-slate-600">
                        Revenue: {formatCurrency(service.total_revenue)} · Avg price: {formatCurrency(service.avg_price)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No state service activity yet" description="Provider analytics will appear after local bookings are recorded." />
              )}
            </SectionCard>
          </div>
        </div>
      ) : null}

      {activeTab === 'tracking' ? (
        <TransportationFleetTracker />
      ) : null}

      {activeTab === 'bookings' ? (
        <SectionCard
          title="State booking queue"
          description="All transportation bookings linked to properties inside your assigned jurisdiction."
          className="state-trans-bookings-section"
        >
          {bookings.length ? (
            <div className="space-y-3">
              {[...bookings].sort((a, b) => (String(b.id) === highlightedBookingId) - (String(a.id) === highlightedBookingId)).map((booking) => (
                <div key={booking.id} className={`rounded-2xl border p-4 ${String(booking.id) === highlightedBookingId ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}>
                  <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                    <div>
                      <p className="font-semibold text-slate-900">
                        #{booking.id} · {booking.tenant_name || 'Unknown tenant'}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {booking.property_title || 'Unknown property'} · {booking.property_city || 'Unknown city'}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {booking.service_name || 'Unknown service'} · {formatCurrency(booking.total_price)}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">{formatDateTime(booking.created_at)}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <StatusPill value={booking.booking_status} />
                      <StatusPill value={booking.payment_status} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No state bookings found" description="Bookings from your state scope will appear here." />
          )}
        </SectionCard>
      ) : null}

      {activeTab === 'services' ? (
        <SectionCard
          title="Services visible in your jurisdiction"
          description="Transportation services with booking activity mapped to your state scope."
          className="state-trans-services-section"
        >
          {services.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {services.map((service) => (
                <div key={service.id} className="rounded-2xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900">{service.service_name}</p>
                      <p className="mt-1 text-sm text-slate-500">
                        {service.provider_name || 'No provider'} · {service.service_type}
                      </p>
                    </div>
                    <StatusPill value={service.is_active ? 'active' : 'inactive'} />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs uppercase tracking-wide text-slate-400">Base price</p>
                      <p className="mt-1 font-semibold text-slate-900">{formatCurrency(service.base_price)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs uppercase tracking-wide text-slate-400">State bookings</p>
                      <p className="mt-1 font-semibold text-slate-900">{service.total_bookings || 0}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No services found" description="Once providers serve your jurisdiction, they will appear here." />
          )}
        </SectionCard>
      ) : null}

      {activeTab === 'alerts' ? (
        <SectionCard
          className="state-trans-alerts-section"
          title="Jurisdiction alerts"
          description="Resolve operational or payment issues affecting transportation requests in your state."
        >
          {alerts.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {alerts.map((alert) => (
                <div key={alert.id} className="rounded-2xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900">{alert.alert_title}</p>
                      <p className="mt-2 text-sm text-slate-500">{alert.alert_description || 'No description'}</p>
                    </div>
                    <StatusPill value={alert.alert_level} />
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    {alert.city || dashboard?.jurisdiction?.city || dashboard?.jurisdiction?.state || 'State scope'} · {formatDateTime(alert.created_at)}
                  </p>
                  <button
                    type="button"
                    onClick={() => resolveAlert(alert.id)}
                    disabled={actionKey === `alert-${alert.id}`}
                    className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {actionKey === `alert-${alert.id}` ? 'Resolving...' : 'Resolve alert'}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No open alerts in your state" description="Current issues have been cleared for your jurisdiction." />
          )}
        </SectionCard>
      ) : null}

      {activeTab === 'support-escalations' ? (
        <DepartmentSupportEscalations department="transportation" title="Transportation Support Escalations" />
      ) : null}

      {activeTab === 'jurisdiction' ? (
        <SectionCard
          title="Assigned transportation jurisdiction"
          description="This is the monitoring scope configured for your account."
          className="state-trans-jurisdiction-section"
        >
          {jurisdiction.length ? (
            <div className="space-y-3">
              {jurisdiction.map((item) => (
                <div key={`${item.state}-${item.city || 'all'}`} className="rounded-2xl border border-slate-200 p-4">
                  <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {item.state}{item.city ? ` · ${item.city}` : ' · All cities'}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        Assigned {formatDateTime(item.assigned_at)} by {item.assigned_by_name || 'system'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <StatusPill value={item.can_monitor_bookings ? 'active' : 'inactive'} />
                      <StatusPill value={item.can_manage_services ? 'info' : 'default'} />
                      <StatusPill value={item.can_view_analytics ? 'completed' : 'default'} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No jurisdiction found" description="A super admin needs to assign your transportation monitoring scope." />
          )}
        </SectionCard>
      ) : null}

      {activeTab === 'analytics' ? (
        <div className="state-trans-analytics-section grid gap-6 xl:grid-cols-2">
          <SectionCard
            title="Revenue trend"
            description="Completed transportation revenue inside your state scope."
          >
            {analytics?.revenue_trends?.length ? (
              <div className="space-y-3">
                {analytics.revenue_trends.map((item) => (
                  <div key={item.date} className="flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-3">
                    <div>
                      <p className="font-semibold text-slate-900">{formatDateTime(item.date)}</p>
                      <p className="text-sm text-slate-500">{item.booking_count || 0} bookings</p>
                    </div>
                    <p className="font-semibold text-slate-900">{formatCurrency(item.daily_revenue)}</p>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No revenue data yet" description="Completed payments will populate this trend." />
            )}
          </SectionCard>

          <SectionCard
            title="Top properties"
            description="Properties with the highest transportation volume in your state."
          >
            {analytics?.top_properties?.length ? (
              <div className="space-y-3">
                {analytics.top_properties.map((property) => (
                  <div key={property.id} className="flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-3">
                    <div>
                      <p className="font-semibold text-slate-900">{property.title}</p>
                      <p className="text-sm text-slate-500">
                        {property.city || 'Unknown city'} · {property.area || 'Unknown area'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-slate-900">{property.booking_count || 0} bookings</p>
                      <p className="text-sm text-slate-500">{formatCurrency(property.total_revenue)}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No property analytics yet" description="Property movement data will appear here." />
            )}
          </SectionCard>
        </div>
      ) : null}
        </div>
      </div>
    </div>
  );
}
