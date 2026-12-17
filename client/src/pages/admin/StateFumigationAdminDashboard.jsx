import DashboardKit from '../../components/common/DashboardKit';
import TransportWorkspace from '../../components/admin/TransportWorkspace';
import { useAuth } from '../../hooks/useAuth';
import FumigationCleaningAdmin from '../../components/fumigation/FumigationCleaningAdmin';
import useFumigationOverview from '../../components/fumigation/useFumigationOverview';
import { fmtCount, shortcutCards } from '../../components/common/dashboardOverview';

const StateFumigationAdminDashboard = () => {
  const { user } = useAuth();
  const overview = useFumigationOverview();
  const isZonal = String(user?.user_type || '').trim().toLowerCase() === 'zonal_fumigation_admin';

  return (
    <>
<DashboardKit
          title={isZonal ? 'Zonal Fumigation' : 'State Fumigation'}
          subtitle={isZonal ? 'Fumigation and cleaning bookings across states in your zone.' : 'Fumigation and cleaning bookings across LGAs in your state.'}
          heroStats={[
            { label: 'Bookings', value: fmtCount(overview.stats.total_bookings ?? overview.bookings.length), detail: 'in your scope' },
            { label: 'Pending', value: fmtCount(overview.operations.pending), detail: 'awaiting action' },
            { label: 'Providers', value: fmtCount(overview.stats.active_providers ?? overview.providers.length), detail: 'active providers' },
          ]}
          statCards={[...overview.cards('state-fumigation-workspace'), ...shortcutCards([
            { label: 'Bookings Queue', description: 'Fumigation bookings', badge: overview.bookings.length, scrollTo: 'state-fumigation-workspace' },
            { label: 'Providers', description: 'Service providers', badge: overview.providers.length, scrollTo: 'state-fumigation-workspace' },
            { label: 'Cleaning', description: 'Cleaning bookings', scrollTo: 'state-fumigation-workspace' },
            { label: 'Coverage', description: 'Areas covered', scrollTo: 'state-fumigation-workspace' },
          ])]}
          chart={overview.chart}
          activity={overview.activity({ label: 'View all', scrollTo: 'state-fumigation-workspace' })}
          scope={user?.assigned_zone || user?.assigned_state || ''}
          actions={[{ label: 'Bookings', detail: 'Fumigation bookings', scrollTo: 'state-fumigation-workspace' }, { label: 'Providers', detail: 'Service providers', scrollTo: 'state-fumigation-workspace' }, { label: 'Cleaning', detail: 'Cleaning bookings', scrollTo: 'state-fumigation-workspace' }, { label: 'Coverage', detail: 'Areas covered', scrollTo: 'state-fumigation-workspace' }]}
          alert={{ title: 'Bookings in your scope', body: 'Review fumigation and cleaning bookings in your scope.', scrollTo: 'state-fumigation-workspace' }}
          services={[{ label: 'Refresh', description: 'Reload bookings and providers', onClick: overview.load }]}
        />
              <TransportWorkspace service="fumigation" />
      <div id="state-fumigation-workspace">
      <FumigationCleaningAdmin
      title={isZonal ? 'Zonal Fumigation Dashboard' : 'State Fumigation Dashboard'}
      subtitle={
        isZonal
          ? 'Oversee fumigation and cleaning bookings across states in your assigned geopolitical zone.'
          : 'Oversee fumigation and cleaning bookings across LGAs in your assigned state.'
      }
      scopeLabel={
        isZonal
          ? (user?.assigned_zone ? `Zone scope: ${user.assigned_zone}` : 'Zone scope not configured')
          : (user?.assigned_state ? `State scope: ${user.assigned_state}` : 'State scope not configured')
      }
      hideOverviewStats
      />
      </div>
    </>
  );
};

export default StateFumigationAdminDashboard;
