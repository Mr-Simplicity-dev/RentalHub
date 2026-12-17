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
          actions={[{ label: 'Bookings', scrollTo: 'state-fumigation-workspace' }, { label: 'Providers', scrollTo: 'state-fumigation-workspace' }, { label: 'Cleaning', scrollTo: 'state-fumigation-workspace' }, { label: 'Coverage', scrollTo: 'state-fumigation-workspace' }]}
          alert={{ message: 'Review fumigation and cleaning bookings in your scope', scrollTo: 'state-fumigation-workspace' }}
          services={[{ label: 'Fumigation', scrollTo: 'state-fumigation-workspace' }, { label: 'Cleaning', scrollTo: 'state-fumigation-workspace' }, { label: 'Providers', scrollTo: 'state-fumigation-workspace' }, { label: 'Reports', scrollTo: 'state-fumigation-workspace' }]}
          promo={{ title: 'Clean homes, trusted providers', body: 'Oversee fumigation and cleaning bookings across your assigned area.', cta: 'Open workspace', scrollTo: 'state-fumigation-workspace' }}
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
