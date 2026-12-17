import '../StaffWorkspace.css';
import React, { useMemo } from 'react';
import {
  FaCheckCircle,
  FaEnvelope,
  FaGavel,
  FaIdCard,
  FaTachometerAlt,
  FaUserCircle,
} from 'react-icons/fa';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from 'react-i18next';
import DashboardShell from '../../components/common/DashboardShell';

const ROLE_HOME = {
  lawyer: '/lawyer',
  state_lawyer: '/lawyer/state',
  zonal_lawyer: '/lawyer/zonal',
  super_lawyer: '/lawyer/super',
};

/**
 * Lawyer shell (base/state/zonal/super): the shared Super-Admin-standard
 * DashboardShell with this role's own nav and nested destinations, so the
 * sidebar/header/global search/breadcrumb/help stay persistent across
 * Overview, Verify Evidence, Messages, Legal Support, Verification Status
 * and Profile.
 */
const LawyerLayout = () => {
  const { user } = useAuth();
  const { t } = useTranslation();

  const role = String(user?.user_type || 'lawyer').trim().toLowerCase();
  const homePath = ROLE_HOME[role] || ROLE_HOME.lawyer;
  const roleTitle = t(`lawyer_layout.${role}.title`);
  const dashboardLabel = t(`lawyer_layout.${role}.dashboard_label`);
  const roleDisplayLabel = t(`lawyer_layout.${role}.role_label`);
  const scopeLabel = user?.assigned_state
    ? `${user.assigned_state}${user.assigned_city ? `, ${user.assigned_city}` : ''}`
    : undefined;

  const navItems = useMemo(
    () => [
      { to: homePath, label: dashboardLabel, icon: FaTachometerAlt, end: true, dataTourId: 'sidebar-dashboard' },
      { to: `${homePath}/verify-case`, label: t('lawyer_layout.verify_evidence'), icon: FaCheckCircle, dataTourId: 'sidebar-evidence' },
      { to: `${homePath}/messages`, label: t('lawyer_layout.messages'), icon: FaEnvelope, dataTourId: 'sidebar-messages' },
      { to: `${homePath}/assistance`, label: t('lawyer_layout.legal_support'), icon: FaGavel, dataTourId: 'sidebar-legal-support' },
      { to: `${homePath}/verification-status`, label: t('lawyer_layout.verification_status'), icon: FaIdCard, dataTourId: 'sidebar-verification' },
      { to: `${homePath}/profile`, label: t('lawyer_layout.profile'), icon: FaUserCircle, dataTourId: 'sidebar-profile' },
    ],
    [dashboardLabel, homePath, t]
  );

  return (
    <DashboardShell
      roleLabel={roleDisplayLabel}
      panelTitle={roleTitle}
      scopeLabel={scopeLabel}
      homePath={homePath}
      navItems={navItems}
      helpPath={`${homePath}/assistance`}
      profilePath={`${homePath}/profile`}
    />
  );
};

export default LawyerLayout;
