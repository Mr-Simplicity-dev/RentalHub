import DashboardKit from '../../components/common/DashboardKit';
import { categoryChart, fmtCount, recentActivity, shortcutCards } from '../../components/common/dashboardOverview';
import PropertyProtectionEntry from '../../components/common/PropertyProtectionEntry';
import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import { toast } from 'react-toastify';
import { approvalService } from '../../services/approvalService';
import CommissionWithdrawalBanner from '../../components/admin/CommissionWithdrawalBanner';
import PropertyRequestWorkflowPanel from '../../components/admin/PropertyRequestWorkflowPanel';
import TenancyWorkflowPanel from '../../components/admin/TenancyWorkflowPanel';

const AdminDashboard = () => {
  const { user } = useAuth();
  const location = useLocation();
  const activeTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const role = String(user?.user_type || '').trim().toLowerCase();
  const isLgaOperationsAdmin = ['admin', 'lga_admin'].includes(role);
  const isLgaSupportAdmin = role === 'lga_support_admin';
  const isZonalAdmin = role === 'zonal_admin';
  const dashboardTitle = isLgaSupportAdmin
    ? 'Customer Support'
    : isZonalAdmin
    ? 'Zonal Admin Dashboard'
    : isLgaOperationsAdmin
    ? 'LGA Admin Dashboard'
    : 'Admin Dashboard';

  const [stats, setStats] = useState({
    totalUsers: 0,
    totalProperties: 0,
    applications: 0,
    pendingVerifications: 0,
  });

  const [scope, setScope] = useState({ assignedState: null, assignedCity: null });
  const [statePerformance, setStatePerformance] = useState([]);
  const [escalationLoading, setEscalationLoading] = useState('');

  useEffect(() => {
    const loadStats = async () => {
      if (role === 'lga_support_admin') {
        setScope({
          assignedState: user?.assigned_state || null,
          assignedCity: user?.assigned_city || null,
        });
        return;
      }

      try {
        const { data } = await api.get(isZonalAdmin ? '/zonal-admin/dashboard' : '/admin/stats');

        if (data.success) {
          setStats({
            totalUsers: data.data.totalUsers,
            totalProperties: data.data.totalProperties,
            applications: data.data.applications,
            pendingVerifications: data.data.pendingVerifications,
          });
          if (data.data.scope) {
            setScope(data.data.scope);
          }
          setStatePerformance(data.data.statePerformance || []);
        }
      } catch (err) {
        console.error('Failed to load admin stats', err);
      }
    };

    loadStats();
  }, [role, user?.assigned_city, user?.assigned_state, user?.assigned_zone, isZonalAdmin]);

  const requestEscalation = async (actionType, summary) => {
    try {
      setEscalationLoading(actionType);
      await approvalService.requestSensitiveActionEscalation({
        actionType,
        summary,
        payload: {
          admin_id: user?.id,
          admin_name: user?.full_name,
          admin_email: user?.email,
          admin_role: user?.user_type,
          assigned_state: scope.assignedState,
          assigned_city: scope.assignedCity,
        },
      });
      toast.success('Escalation request sent to Super Admin');
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || 'Failed to send escalation');
    } finally {
      setEscalationLoading('');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-admin-50 via-white to-admin-100/40 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
<DashboardKit
          activeValue={activeTab}
          title={dashboardTitle}
          subtitle="Users, properties, applications and verifications in your assigned scope."
          heroStats={[
            { label: 'Users', value: fmtCount(stats.totalUsers), detail: 'in your scope' },
            { label: 'Properties', value: fmtCount(stats.totalProperties), detail: 'listings in your scope' },
            { label: 'Applications', value: fmtCount(stats.applications), detail: 'received' },
          ]}
          statCards={[
            { label: 'Total Users', value: fmtCount(stats.totalUsers), detail: 'Manage users', to: '/admin/users' },
            { label: 'Total Properties', value: fmtCount(stats.totalProperties), detail: 'All listings', to: '/admin/properties' },
            { label: 'Applications', value: fmtCount(stats.applications), detail: 'Review applications', to: '/admin/applications' },
            { label: 'Pending Verifications', value: fmtCount(stats.pendingVerifications), detail: 'Identity checks', to: '/admin/verifications' },
            ...shortcutCards([
              { label: 'Property Approvals', description: 'Listings waiting for approval review', to: '/admin/properties?review=pending' },
              { label: 'Property Requests', description: 'Tenant requests assigned to your scope', to: '?tab=property_requests' },
              { label: 'Lawyer Invites', description: 'Invite and manage platform lawyers', to: '/admin/lawyer-invites' },
              { label: 'Agents', description: 'Registered agents in your scope', to: '/admin/agents' },
              { label: 'Compliance', description: 'Compliance checks and oversight', to: '/admin/compliance' },
            ]),
          ]}
          chart={isZonalAdmin && statePerformance.length
            ? categoryChart('Properties by state', statePerformance.map((item) => ({ label: item.state_name, value: item.properties })), 'Listings per state in your zone')
            : categoryChart('Scope overview', [
              { label: 'Users', value: stats.totalUsers },
              { label: 'Properties', value: stats.totalProperties },
              { label: 'Applications', value: stats.applications },
              { label: 'Verifications', value: stats.pendingVerifications },
            ], 'Real counts in your assigned scope')}
          activity={recentActivity([], { label: 'View all', to: '/admin/applications' })}
          scope={scope.assignedZone || scope.assignedState || user?.assigned_state || ''}
          actions={[{ label: 'Users', detail: `${fmtCount(stats.totalUsers)} total`, to: '/admin/users' }, { label: 'Properties', detail: `${fmtCount(stats.totalProperties)} listings`, to: '/admin/properties' }, { label: 'Applications', detail: `${fmtCount(stats.applications)} received`, badge: Number(stats.applications) || undefined, to: '/admin/applications' }, { label: 'Verifications', detail: Number(stats.pendingVerifications) > 0 ? `${stats.pendingVerifications} pending` : 'Identity checks', badge: Number(stats.pendingVerifications) || undefined, to: '/admin/verifications' }]}
          alert={{ title: 'Identity verifications pending', body: Number(stats.pendingVerifications) > 0 ? `${stats.pendingVerifications} verification request${Number(stats.pendingVerifications) === 1 ? '' : 's'} need attention. Process pending identity checks quickly to reduce refund and dispute delays.` : 'Review pending identity verifications to reduce refund and dispute delays.', to: '/admin/verifications' }}
        />
      {activeTab === 'overview' && <PropertyProtectionEntry />}

        {['admin', 'lga_admin', 'lga_support_admin'].includes(role) && (scope.assignedState || scope.assignedCity) && (
          <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-center">
            <p className="text-sm font-semibold text-blue-900">Your Jurisdiction</p>
            <p className="mt-1 text-sm font-medium text-blue-800">
              {scope.assignedState}
              {scope.assignedCity ? ` - ${scope.assignedCity} Local Government` : ''}
            </p>
            <p className="mx-auto mt-2 max-w-2xl text-xs text-blue-700">
              You are authorized to work only within this local government area.
            </p>
          </div>
        )}

        {isZonalAdmin && scope.assignedZone && (
          <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-center">
            <p className="text-sm font-semibold text-blue-900">Your Jurisdiction</p>
            <p className="mt-1 text-lg font-bold text-blue-800">{scope.assignedZone}</p>
            <p className="mt-1 text-xs text-blue-700">{(scope.states || []).join(', ')}</p>
            <Link
              to="/admin/zonal-support-dashboard"
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Open Support Desk
            </Link>
          </div>
        )}

        {isLgaOperationsAdmin && (
          <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-semibold text-amber-900">
              Sensitive Actions Require Super Admin Review
            </p>
            <p className="mt-1 text-xs text-amber-800">
              Use these escalation actions to keep approvals auditable and coordinated.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => requestEscalation('high_value_refund', 'Request review for high-value refund approval above local threshold')}
                disabled={escalationLoading !== ''}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                {escalationLoading === 'high_value_refund' ? 'Sending...' : 'Escalate High-Value Refund'}
              </button>
              <button
                type="button"
                onClick={() => requestEscalation('property_delist', 'Request review before delisting a high-impact property')}
                disabled={escalationLoading !== ''}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                {escalationLoading === 'property_delist' ? 'Sending...' : 'Escalate Property Delist'}
              </button>
              <button
                type="button"
                onClick={() => requestEscalation('admin_account_change', 'Request review for admin account suspension/reactivation decision')}
                disabled={escalationLoading !== ''}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                {escalationLoading === 'admin_account_change' ? 'Sending...' : 'Escalate Admin Account Change'}
              </button>
            </div>
          </div>
        )}

        {/* Commission Withdrawal Banner */}
        {!isZonalAdmin && <div className="mb-6">
          <CommissionWithdrawalBanner />
        </div>}

        {!isZonalAdmin && activeTab === 'property_requests' && (
          <div data-tour-id="admin-property-requests" className="space-y-6">
            <PropertyRequestWorkflowPanel
              mode="state"
              title="LGA Tenant Property Requests"
            />
            <TenancyWorkflowPanel title="LGA Tenancy Grace and Refund Enablement" />
          </div>
        )}

        {activeTab !== 'property_requests' && (
          <>
        {isZonalAdmin && (
          <div className="admin-reports-section overflow-x-auto rounded-lg bg-white p-4 shadow">
            <h2 className="mb-3 text-lg font-semibold">State Performance</h2>
            <table className="min-w-full text-sm">
              <thead><tr><th className="p-2 text-left">State</th><th className="p-2 text-right">Properties</th><th className="p-2 text-right">Applications</th></tr></thead>
              <tbody>{statePerformance.map((item) => (
                <tr key={item.state_name} className="border-t"><td className="p-2">{item.state_name}</td><td className="p-2 text-right">{item.properties}</td><td className="p-2 text-right">{item.applications}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}

          </>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
