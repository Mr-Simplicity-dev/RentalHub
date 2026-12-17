import DashboardKit from '../../components/common/DashboardKit';
import VolunteerRecruitmentControls from '../../components/admin/VolunteerRecruitmentControls';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';

import api from '../../services/api';
import {
  MetricCard,
  LoadingState,
  ErrorState,
  formatCurrency,
} from '../../components/admin/RecruitmentAdminUi';
import {
  RecruitmentOverviewTab,
  RecruitmentCyclesTab,
  RecruitmentRolesTab,
  RecruitmentLocationsTab,
  RecruitmentApplicantsTab,
  RecruitmentInterviewTab,
} from '../../components/admin/RecruitmentTabs';


export default function RecruitmentAdminDashboard() {
  const location = useLocation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState(() => {
    return new URLSearchParams(location.search).get('tab') || 'overview';
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Core data
  const [status, setStatus] = useState({ is_active: false });
  const [analytics, setAnalytics] = useState(null);
  const [cycles, setCycles] = useState([]);
  const [roles, setRoles] = useState([]);
  const [locations, setLocations] = useState([]);
  const [states, setStates] = useState([]);

  const activeLocations = React.useMemo(
    () => locations.filter((loc) => loc.is_active),
    [locations]
  );

  // ─── Sync URL tab ─────────────────────────────────────
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabFromUrl = params.get('tab');
    if (tabFromUrl && tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [location.search, activeTab]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const currentTab = params.get('tab') || 'overview';
    if (activeTab !== currentTab) {
      params.set('tab', activeTab);
      navigate({ search: params.toString() }, { replace: true });
    }
  }, [activeTab, navigate, location.search]);

  // ─── Load core data ───────────────────────────────────
  const loadCore = useCallback(async (showRefresh = false) => {
    try {
      if (showRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError('');

      const [statusRes, cyclesRes, rolesRes, statesRes, locationsRes, analyticsRes] =
        await Promise.all([
          api.get('/recruitment/status'),
          api.get('/recruitment/admin/cycles'),
          api.get('/recruitment/admin/roles'),
          api.get('/recruitment/locations/states'),
          api.get('/recruitment/admin/locations'),
          api.get('/recruitment/admin/analytics'),
        ]);

      setStatus(statusRes.data?.data || { is_active: false });
      setCycles(cyclesRes.data?.data || []);
      setRoles(rolesRes.data?.data || []);
      setStates(statesRes.data?.data || []);
      setLocations(locationsRes.data?.data || []);
      setAnalytics(analyticsRes.data?.data || null);
    } catch (error) {
      const message =
        error.response?.data?.message || 'Failed to load recruitment dashboard';
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  // ─── Toggle recruitment open/close ────────────────────
  const toggleRecruitment = useCallback(async () => {
    try {
      const next = !status.is_active;
      await api.put('/recruitment/admin/settings/toggle', { is_active: next });
      setStatus({ is_active: next });
      toast.success(next ? 'Recruitment opened for applications' : 'Recruitment closed');
    } catch (error) {
      toast.error(
        error.response?.data?.message || 'Failed to update recruitment status'
      );
    }
  }, [status.is_active]);

  // ─── Loading state ────────────────────────────────────
  if (loading) {
    return <LoadingState label="Loading recruitment admin console..." />;
  }

  if (loadError) {
    return <ErrorState message={loadError} onRetry={() => loadCore()} />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-100/40 p-6">

      <div className="mx-auto max-w-7xl">
        <div className="space-y-6">
<DashboardKit
          activeValue={activeTab}
          title="Recruitment Admin"
          scope="National"
          actions={[{ label: 'Overview', detail: status.is_active ? 'Recruitment open' : 'Recruitment closed', value: 'overview', onClick: () => setActiveTab('overview') }, { label: 'Cycles', detail: cycles.length ? `${cycles.length} cycles` : 'Recruitment cycles', badge: cycles.length || undefined, value: 'cycles', onClick: () => setActiveTab('cycles') }, { label: 'Applicants', detail: analytics?.total_applicants ? `${analytics.total_applicants} total` : 'Waiting for processing', badge: analytics?.total_applicants || undefined, value: 'applicants', onClick: () => setActiveTab('applicants') }, { label: 'Interviews', detail: analytics?.interview?.completed ? `${analytics.interview.completed} completed` : 'Schedule and review', value: 'interviews', onClick: () => setActiveTab('interviews') }]}
          alert={{ title: 'Applicants waiting for processing', body: analytics?.total_applicants ? `${analytics.total_applicants} applicant${analytics.total_applicants === 1 ? '' : 's'} on record. Review those waiting for processing.` : 'Review applicants waiting for processing.', onClick: () => setActiveTab('applicants') }}
          services={[{ label: 'Roles & Fees', description: 'Open roles and their application fees', badge: roles.length || undefined, value: 'roles', onClick: () => setActiveTab('roles') }, { label: 'Locations', description: 'Recruitment locations and coverage', badge: locations.length || undefined, value: 'locations', onClick: () => setActiveTab('locations') }, { label: 'Code of Conduct', description: 'Staff conduct rules and submissions', to: '/admin/code-of-conduct' }, { label: 'Refresh', description: 'Reload recruitment data', onClick: () => loadCore(true) }, { label: status.is_active ? 'Close Recruitment' : 'Open Recruitment', description: status.is_active ? 'Stop accepting new applications' : 'Start accepting applications', onClick: toggleRecruitment }]}
          servicesViewAll={{ onClick: () => setActiveTab('applicants') }}
        />
          <VolunteerRecruitmentControls status={status} analytics={analytics} onUpdated={loadCore} disabled={loading} />

          {/* ── Metric Cards ───────────────────────────── */}
          <div className="recruitment-admin-overview-section grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total Applicants"
              value={analytics?.total_applicants || 0}
              tone="blue"
            />
            <MetricCard
              label="Fees Collected"
              value={formatCurrency(analytics?.total_fees_collected || 0)}
              tone="emerald"
            />
            <MetricCard
              label="Interviews Completed"
              value={analytics?.interview?.completed || 0}
              tone="blue"
            />
            <MetricCard
              label="Active Locations"
              value={activeLocations.length}
              subtext={`${locations.length - activeLocations.length} inactive`}
              tone="amber"
            />
          </div>

          {/* ── Tab Content ────────────────────────────── */}
          {activeTab === 'overview' && (
            <RecruitmentOverviewTab
              analytics={analytics}
              cycles={cycles}
              roles={roles}
              locations={locations}
              activeLocations={activeLocations}
              status={status}
              onRefresh={loadCore}
            />
          )}

          {activeTab === 'cycles' && (
            <div className="recruitment-admin-cycles-section">
            <RecruitmentCyclesTab cycles={cycles} onRefresh={loadCore} />
            </div>
          )}

          {activeTab === 'roles' && (
            <div className="recruitment-admin-roles-section">
              <RecruitmentRolesTab roles={roles} cycles={cycles} onRefresh={loadCore} />
            </div>
          )}

          {activeTab === 'locations' && (
            <div className="recruitment-admin-locations-section">
              <RecruitmentLocationsTab
                locations={locations}
                states={states}
                onRefresh={loadCore}
              />
            </div>
          )}

          {activeTab === 'applicants' && (
            <div className="recruitment-admin-applicants-section">
            <RecruitmentApplicantsTab
              roles={roles}
              onRefreshCore={loadCore}
            />
            </div>
          )}

          {activeTab === 'interviews' && (
            <div className="recruitment-admin-interviews-section">
              <RecruitmentInterviewTab
                cycles={cycles}
                roles={roles}
                onRefreshCore={loadCore}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
