import DashboardKit from '../../components/common/DashboardKit';
import TransportWorkspace from '../../components/admin/TransportWorkspace';
import { useAuth } from '../../hooks/useAuth';
import FumigationCleaningAdmin from '../../components/fumigation/FumigationCleaningAdmin';

const LgaFumigationAdminDashboard = () => {
  const { user } = useAuth();
  const scope = [user?.assigned_state, user?.assigned_city]
    .filter(Boolean)
    .join(', ');

  return (
    <>
<DashboardKit
          title="LGA Fumigation"
          scope={scope || "LGA"}
          actions={[{ label: 'Bookings', detail: 'Fumigation bookings', scrollTo: 'lga-fumigation-workspace' }, { label: 'Providers', detail: 'Service providers', scrollTo: 'lga-fumigation-workspace' }, { label: 'Cleaning', detail: 'Cleaning bookings', scrollTo: 'lga-fumigation-workspace' }, { label: 'Reports', detail: 'LGA activity', scrollTo: 'lga-fumigation-workspace' }]}
          alert={{ title: 'Bookings in your LGA', body: 'Review fumigation and cleaning bookings in your LGA.', scrollTo: 'lga-fumigation-workspace' }}
          services={[]}
        />
              <TransportWorkspace service="fumigation" />
      <div id="lga-fumigation-workspace">
      <FumigationCleaningAdmin
      title="LGA Fumigation Dashboard"
      subtitle="Manage fumigation and cleaning bookings inside your assigned local government."
      scopeLabel={scope ? `Scope: ${scope}` : 'LGA scope not configured'}
      />
      </div>
    </>
  );
};

export default LgaFumigationAdminDashboard;
