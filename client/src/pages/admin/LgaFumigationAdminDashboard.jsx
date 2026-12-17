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
          actions={[{ label: 'Bookings', scrollTo: 'lga-fumigation-workspace' }, { label: 'Providers', scrollTo: 'lga-fumigation-workspace' }, { label: 'Cleaning', scrollTo: 'lga-fumigation-workspace' }, { label: 'Reports', scrollTo: 'lga-fumigation-workspace' }]}
          alert={{ message: 'Review fumigation and cleaning bookings in your LGA', scrollTo: 'lga-fumigation-workspace' }}
          services={[{ label: 'Fumigation', scrollTo: 'lga-fumigation-workspace' }, { label: 'Cleaning', scrollTo: 'lga-fumigation-workspace' }, { label: 'Providers', scrollTo: 'lga-fumigation-workspace' }, { label: 'Coverage', scrollTo: 'lga-fumigation-workspace' }]}
          promo={{ title: 'Clean homes, trusted providers', body: 'Manage fumigation and cleaning bookings inside your assigned local government.', cta: 'Open workspace', scrollTo: 'lga-fumigation-workspace' }}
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
