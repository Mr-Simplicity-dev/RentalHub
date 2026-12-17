import DashboardKit from '../../components/common/DashboardKit';
import TransportWorkspace from '../../components/admin/TransportWorkspace';
import { useAuth } from '../../hooks/useAuth';
import FumigationCleaningAdmin from '../../components/fumigation/FumigationCleaningAdmin';

const StateFumigationAdminDashboard = () => {
  const { user } = useAuth();
  const isZonal = String(user?.user_type || '').trim().toLowerCase() === 'zonal_fumigation_admin';

  return (
    <>
<DashboardKit
          title={isZonal ? 'Zonal Fumigation' : 'State Fumigation'}
          scope={user?.assigned_zone || user?.assigned_state || ''}
          actions={[{ label: 'Bookings', detail: 'Fumigation bookings', scrollTo: 'state-fumigation-workspace' }, { label: 'Providers', detail: 'Service providers', scrollTo: 'state-fumigation-workspace' }, { label: 'Cleaning', detail: 'Cleaning bookings', scrollTo: 'state-fumigation-workspace' }, { label: 'Coverage', detail: 'Areas covered', scrollTo: 'state-fumigation-workspace' }]}
          alert={{ title: 'Bookings in your scope', body: 'Review fumigation and cleaning bookings in your scope.', scrollTo: 'state-fumigation-workspace' }}
          services={[]}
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
      />
      </div>
    </>
  );
};

export default StateFumigationAdminDashboard;
