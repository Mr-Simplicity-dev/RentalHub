import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
export default function AssistedRegistrationCard({ onClick, className = 'block px-4 py-3 text-sm font-semibold text-gray-700 hover:bg-primary-50' } = {}) {
  const { user } = useAuth();
  if (!['super_admin', 'super_support_admin', 'zonal_admin', 'state_support_admin', 'lga_support_admin'].includes(user?.user_type)) return null;
  return <Link to="/admin/assisted-registration" onClick={onClick} className={className}>Assisted Registration &amp; Receipts</Link>;
}
