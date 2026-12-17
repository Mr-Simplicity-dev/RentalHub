import DashboardKit from '../../components/common/DashboardKit';
import TransportWorkspace from '../../components/admin/TransportWorkspace';
import { useAuth } from '../../hooks/useAuth';
import FumigationCleaningAdmin from '../../components/fumigation/FumigationCleaningAdmin';
import useFumigationOverview from '../../components/fumigation/useFumigationOverview';
import { fmtCount, shortcutCards } from '../../components/common/dashboardOverview';

const LgaFumigationAdminDashboard = () => {
  const { user } = useAuth();
  const overview = useFumigationOverview();
  const scope = [user?.assigned_state, user?.assigned_city]
    .filter(Boolean)
    .join(', ');

  return (
    <>
<DashboardKit
          title="LGA Fumigation"
          subtitle="Fumigation and cleaning bookings inside your assigned local government."
          heroStats={[
            { label: 'Bookings', value: fmtCount(overview.stats.total_bookings ?? overview.bookings.length), detail: 'in your LGA' },
            { label: 'Pending', value: fmtCount(overview.operations.pending), detail: 'awaiting action' },
            { label: 'Providers', value: fmtCount(overview.stats.active_providers ?? overview.providers.length), detail: 'active providers' },
          ]}
          statCards={[...overview.cards('lga-fumigation-workspace'), ...shortcutCards([
            { label: 'Bookings Queue', description: 'Fumigation bookings', badge: overview.bookings.length, scrollTo: 'lga-fumigation-workspace' },
            { label: 'Providers', description: 'Service providers', badge: overview.providers.length, scrollTo: 'lga-fumigation-workspace' },
            { label: 'Cleaning', description: 'Cleaning bookings', scrollTo: 'lga-fumigation-workspace' },
            { label: 'Reports', description: 'LGA activity', scrollTo: 'lga-fumigation-workspace' },
          ])]}
          chart={overview.chart}
          activity={overview.activity({ label: 'View all', scrollTo: 'lga-fumigation-workspace' })}
          scope={scope || "LGA"}
          actions={[{ label: 'Bookings', detail: 'Fumigation bookings', scrollTo: 'lga-fumigation-workspace' }, { label: 'Providers', detail: 'Service providers', scrollTo: 'lga-fumigation-workspace' }, { label: 'Cleaning', detail: 'Cleaning bookings', scrollTo: 'lga-fumigation-workspace' }, { label: 'Reports', detail: 'LGA activity', scrollTo: 'lga-fumigation-workspace' }]}
          alert={{ title: 'Bookings in your LGA', body: 'Review fumigation and cleaning bookings in your LGA.', scrollTo: 'lga-fumigation-workspace' }}
          services={[{ label: 'Refresh', description: 'Reload bookings and providers', onClick: overview.load }]}
        />
              <TransportWorkspace service="fumigation" />
      <div id="lga-fumigation-workspace">
      <FumigationCleaningAdmin
      title="LGA Fumigation Dashboard"
      subtitle="Manage fumigation and cleaning bookings inside your assigned local government."
      scopeLabel={scope ? `Scope: ${scope}` : 'LGA scope not configured'}
      hideOverviewStats
      />
      </div>
    </>
  );
};

export default LgaFumigationAdminDashboard;
