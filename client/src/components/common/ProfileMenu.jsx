import React from 'react';
import { NavLink } from 'react-router-dom';
import { FaChevronDown, FaIdCard, FaQuestionCircle, FaSignOutAlt, FaUserCircle } from 'react-icons/fa';
import RoleBadge from './RoleBadge';
import UserAvatar from './UserAvatar';

/**
 * ProfileMenu — the ONE profile dropdown for all 22 dashboards.
 * Both shells (AdminLayout for the 18 admin dashboards, DashboardShell for
 * tenant/landlord/agent/marketing/lawyer) render this exact component, so
 * the top-right avatar menu is identical everywhere: name/email/role header,
 * Profile, My Staff Identity (staff dashboards that pass identityPath),
 * Help and support (customer-facing dashboards that pass helpPath), Logout.
 * No dashboard defines its own variant.
 */
export default function ProfileMenu({
  user,
  displayName,
  roleLabel,
  role,
  open,
  onToggle,
  onClose,
  onLogout,
  profilePath,
  identityPath,
  helpPath,
  menuRef,
  testIdPrefix,
}) {
  const tid = (id) => (testIdPrefix ? `${testIdPrefix}-${id}` : undefined);
  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        data-testid={tid('user-menu-button')}
        data-tour-id="header-user-menu"
        onClick={onToggle}
        className="flex items-center gap-2.5 rounded-full border border-gray-200 bg-white py-1.5 pl-1.5 pr-3 text-left shadow-sm transition hover:bg-gray-50"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
      >
        <UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-xs shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" />
        <span className="hidden min-w-0 2xl:block">
          <span className="block max-w-[160px] truncate text-sm font-semibold text-gray-900">{displayName}</span>
          <span className="block max-w-[160px] truncate text-xs text-gray-500">{roleLabel}</span>
        </span>
        <FaChevronDown aria-hidden="true" className={`text-xs text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div data-testid={tid('user-menu-dropdown')} className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-gray-100 bg-white py-2 shadow-xl" role="menu">
          <div className="border-b border-gray-100 px-4 py-3">
            <p className="truncate text-sm font-semibold text-gray-900">{displayName}</p>
            {user?.email && <p className="truncate text-xs text-gray-500">{user.email}</p>}
            {role && <RoleBadge role={role} className="mt-2" />}
          </div>
          {profilePath && (
            <NavLink to={profilePath} className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition hover:bg-gray-50 hover:text-gray-900" onClick={onClose} role="menuitem">
              <FaUserCircle className="text-xs text-gray-500" aria-hidden="true" /> Profile
            </NavLink>
          )}
          {identityPath && (
            <NavLink to={identityPath} className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#0a2a5e] transition hover:bg-blue-50" onClick={onClose} role="menuitem">
              <FaIdCard className="text-xs text-[#0a2a5e]" aria-hidden="true" /> My Staff Identity
            </NavLink>
          )}
          {helpPath && (
            <NavLink to={helpPath} className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition hover:bg-gray-50 hover:text-gray-900" onClick={onClose} role="menuitem">
              <FaQuestionCircle className="text-xs text-gray-500" aria-hidden="true" /> Help and support
            </NavLink>
          )}
          <button type="button" data-testid={tid('logout-button')} onClick={onLogout} className="flex w-full items-center gap-2 border-t border-gray-100 px-4 py-2.5 text-left text-sm text-red-600 transition hover:bg-red-50" role="menuitem">
            <FaSignOutAlt className="text-xs" aria-hidden="true" /> Logout
          </button>
        </div>
      )}
    </div>
  );
}
