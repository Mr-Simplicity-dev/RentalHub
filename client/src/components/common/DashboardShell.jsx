import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  FaBars, FaBell, FaChevronDown, FaGlobe, FaHeadset, FaIdCard,
  FaQuestionCircle, FaSearch, FaSignOutAlt, FaTimes, FaUserCircle,
} from 'react-icons/fa';
import api from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import HeadphoneSupportButton from '../calls/HeadphoneSupportButton';
import BackToSuperAdminOverview from '../admin/BackToSuperAdminOverview';
import RoleBadge from './RoleBadge';
import UserAvatar from './UserAvatar';
import { NotificationDayGroups, NotificationSearchField, useNotificationSearch } from './NotificationSearch';
import { collectDomDashboardSearchItems, mergeDashboardSearchResults, searchRegisteredDashboardItems } from './dashboardSearchIndex';

/**
 * DashboardShell — the shared Super-Admin-standard workspace shell for the
 * Agent, Lawyer (base/state/zonal/super) and Marketing Agent dashboards:
 * white sidebar (brand, role pill, scope, own nav, help card, user/logout),
 * sticky header with one dashboard-scoped search (/api/search?scope=, validated on the
 * server; typing never hides nav), headphone support, notification bell
 * (notifications only), help, scope pill and profile menu; a mobile header
 * + drawer with the same search/help; and the "← Overview › Current Page"
 * breadcrumb on every non-overview page. Each dashboard keeps its own
 * navItems, destinations and content — only the shell is shared, so the
 * navigation stays persistent across that role's nested pages.
 *
 * navItems: [{ to, label, icon, end?, badge?, dataTourId? }]
 * Children render as the page content; with no children an <Outlet /> is
 * rendered for nested routes.
 */
export default function DashboardShell({
  roleLabel,
  panelTitle,
  scopeLabel,
  homePath,
  navItems = [],
  helpPath,
  profilePath,
  identityPath,
  searchPlaceholder = 'Search this dashboard...',
  testIdPrefix,
  children,
}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const searchSeq = useRef(0);
  const searchRef = useRef(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifUnreadCount, setNotifUnreadCount] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const { query: notificationQuery, setQuery: setNotificationQuery, visibleNotifications, isSearching } =
    useNotificationSearch(notifications, showNotifications);
  const notifRef = useRef(null);
  const notifRefMobile = useRef(null);
  const [notifVariant, setNotifVariant] = useState('desktop');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const mainRef = useRef(null);

  const displayName = user?.full_name?.trim() || roleLabel || 'RentalHub';
  const tid = (name) => (testIdPrefix ? `${testIdPrefix}-${name}` : undefined);

  // Header search scoped to THIS dashboard only: its own pages + records,
  // no universal/outside results and no outside fallback endpoints.
  const searchScope = (() => {
    const role = String(user?.user_type || '').toLowerCase();
    if (/lawyer/.test(role)) return 'lawyer';
    if (/marketing/.test(role)) return 'marketing';
    if (['tenant','landlord','agent'].includes(role)) return role;
    const label = String(roleLabel || '').toLowerCase();
    if (label.includes('lawyer')) return 'lawyer';
    if (label.includes('marketing')) return 'marketing';
    if (label.includes('tenant')) return 'tenant';
    if (label.includes('landlord')) return 'landlord';
    return 'agent';
  })();
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearchOpen(false); return undefined; }
    setSearchOpen(true);
    setSearchLoading(true);
    setSearchError(false);
    const seq = ++searchSeq.current;
    const pageResults = navItems
      .filter((item) => item.label && item.label.toLowerCase().includes(q.toLowerCase()))
      .map((item) => ({ type: 'page', id: item.to, title: item.label, subtitle: 'This dashboard', path: item.to }));
    // This dashboard's own cards/sections first (e.g. typing "Captured"
    // in Marketing finds the Captured card; clicking opens its details).
    const localResults = mergeDashboardSearchResults(
      [...searchRegisteredDashboardItems(q), ...collectDomDashboardSearchItems(q)],
      pageResults,
    );
    setResults(localResults);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/search', { params: { q, scope: searchScope, base: homePath || location.pathname } });
        if (seq !== searchSeq.current) return;
        const records = res.data?.data?.results || res.data?.results || (Array.isArray(res.data?.data) ? res.data.data : []);
        setResults(mergeDashboardSearchResults(localResults, records));
      } catch {
        if (seq === searchSeq.current && !localResults.length) setSearchError(true);
      }
      finally { if (seq === searchSeq.current) setSearchLoading(false); }
    }, 300);
    return () => clearTimeout(timer);
  }, [query, navItems, searchScope, homePath, location.pathname]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (event.key === 'Escape') { setSearchOpen(false); setShowNotifications(false); setProfileMenuOpen(false); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await api.get('/notifications', { params: { limit: 10 } });
      const items = res.data?.data?.notifications || res.data?.notifications || res.data?.data || [];
      setNotifications(Array.isArray(items) ? items : []);
    } catch {}
    try {
      const countRes = await api.get('/notifications/unread/count');
      setNotifUnreadCount(Number(countRes.data?.data?.unread_count ?? countRes.data?.data?.count ?? 0));
    } catch {}
    try {
      const unreadRes = await api.get('/messages/unread/count');
      setUnreadMessages(Number(unreadRes.data?.data?.unread_count ?? unreadRes.data?.data?.count ?? 0));
    } catch {}
  }, [user?.id]);

  useEffect(() => {
    fetchNotifications();
    const id = setInterval(fetchNotifications, 30000);
    return () => clearInterval(id);
  }, [fetchNotifications]);

  useEffect(() => {
    if (!showNotifications && !profileMenuOpen) return undefined;
    const onDown = (event) => {
      const inNotif = [notifRef.current, notifRefMobile.current].some((el) => el && el.contains(event.target));
      if (!inNotif) setShowNotifications(false);
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showNotifications, profileMenuOpen]);

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  const markNotifAsRead = async (notifId) => {
    try {
      await api.patch(`/notifications/${notifId}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n)));
      setNotifUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {}
  };

  const handleLogout = () => { setProfileMenuOpen(false); logout(); navigate('/login'); };

  const goToResult = (result) => {
    if (!result) return;
    setSearchOpen(false); setQuery('');
    if (typeof result.open === 'function') result.open();
    else if (result.path) navigate(result.path);
  };

  const tabParam = new URLSearchParams(location.search).get('tab');
  const isOverview = location.pathname === homePath && (!tabParam || tabParam === 'overview');
  const breadcrumbLabel = navItems.find((item) => item.to === location.pathname)?.label
    || (tabParam && tabParam !== 'overview'
      ? tabParam.replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
      : location.pathname.split('/').filter(Boolean).pop()?.replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()));

  const navClass = ({ isActive }) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      isActive ? 'bg-[#0a2a5e] text-white' : 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]'
    }`;

  const badgePill = (count) => (count > 0 ? (
    <span className="ml-auto rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-semibold text-white">
      {count > 99 ? '99+' : count}
    </span>
  ) : null);

  const sidebar = (
    <>
      <div className="border-b border-slate-100 px-5 py-2.5" data-tour-id="sidebar-dashboard">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link to="/" className="flex items-center gap-2.5" aria-label="RentalHub home">
              <img src="/rentalhub-mark.svg" alt="" aria-hidden="true" className="h-9 w-9 shrink-0 object-contain" />
              <span className="min-w-0">
                <span className="block truncate text-xl font-extrabold tracking-tight text-[#0a2a5e]">Rental<span className="text-emerald-600">Hub</span></span>
                <span className="block text-[11px] font-medium text-slate-500">Find. Rent. Live Better.</span>
              </span>
            </Link>
            {roleLabel && (
              <span className="mt-1.5 inline-flex items-center rounded-full border border-blue-100 bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#0a2a5e]">{roleLabel}</span>
            )}
            {scopeLabel && (
              <div className="mt-2 inline-flex max-w-full items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
                <span className="truncate">Scope: {scopeLabel}</span>
              </div>
            )}
          </div>
          <button type="button" aria-label="Close menu" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 lg:hidden" onClick={() => setMobileOpen(false)}><FaTimes /></button>
        </div>
      </div>

      <nav aria-label={`${roleLabel || 'Dashboard'} menu`} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const badge = item.badge ?? (item.dataTourId === 'sidebar-messages' ? unreadMessages : 0);
          return (
            <NavLink key={`${item.to}-${item.label}`} to={item.to} end={item.end} className={navClass} data-tour-id={item.dataTourId}>
              {Icon && <Icon className="mr-3 shrink-0" aria-hidden="true" />}
              <span className="min-w-0 truncate">{item.label}</span>
              {badgePill(Number(badge) || 0)}
            </NavLink>
          );
        })}
      </nav>

      {helpPath && (
        <div className="shrink-0 px-3 pb-2">
          <div className="rounded-2xl bg-[#0a2a5e] p-4 text-white">
            <p className="flex items-center gap-2 text-sm font-bold"><FaHeadset aria-hidden="true" /> Need help?</p>
            <p className="mt-1 text-xs text-blue-100">Our support team is here to help you.</p>
            <Link to={helpPath} className="mt-2 inline-flex min-h-10 items-center justify-center rounded-full bg-white px-5 py-1.5 text-sm font-semibold text-[#0a2a5e] transition-colors hover:bg-amber-100">
              Get support
            </Link>
          </div>
        </div>
      )}

      <div className="shrink-0 border-t border-slate-100 p-2.5">
        <div className="mb-1.5 flex items-center gap-3 px-1">
          <UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-sm shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-slate-900">{displayName}</span>
            <span className="block truncate text-xs text-slate-500">{user?.email || roleLabel}</span>
          </span>
        </div>
        <button type="button" onClick={handleLogout} data-tour-id="sidebar-logout" className="flex w-full items-center justify-center rounded-lg px-4 py-1.5 text-sm text-red-600 hover:bg-red-50">
          <FaSignOutAlt className="mr-2" aria-hidden="true" /> Logout
        </button>
      </div>
    </>
  );

  const searchForm = (className, inputRef, label = 'Search this dashboard') => (
    <form
      role="search"
      className={className}
      onSubmit={(event) => { event.preventDefault(); goToResult(results[0]); }}
    >
      <FaSearch aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onFocus={() => { if (query.trim().length >= 2) setSearchOpen(true); }}
        onKeyDown={(event) => { if (event.key === 'Escape') setQuery(''); }}
        placeholder={searchPlaceholder}
        aria-keyshortcuts="Meta+K Control+K"
        aria-label={label}
        className="w-full rounded-full border border-slate-200 bg-white py-2.5 pl-10 pr-16 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#0a2a5e] focus:ring-2 focus:ring-blue-100"
      />
      <kbd aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">⌘K</kbd>
      {searchOpen && query.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
          {searchLoading && <p className="px-4 py-3 text-sm text-slate-500">Searching…</p>}
          {!searchLoading && searchError && results.length === 0 && <p className="px-4 py-3 text-sm text-red-600">Search is unavailable right now. Please try again.</p>}
          {!searchLoading && !searchError && results.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">No results for “{query.trim()}”</p>}
          {results.map((r) => (
            <button key={`${r.type}-${r.id}`} type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-blue-50" onClick={() => goToResult(r)}>
              <span className="shrink-0 rounded-full bg-[#0a2a5e] px-2 py-0.5 text-[10px] font-bold uppercase text-white">{r.type}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-slate-900">{r.title}</span>
                <span className="block truncate text-xs text-slate-500">{r.subtitle}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </form>
  );

  const bell = (variant) => (
    <div className="relative shrink-0" ref={variant === 'mobile' ? notifRefMobile : notifRef}>
      <button
        type="button"
        data-testid={tid('notifications-button')}
        data-tour-id="header-notifications"
        onClick={() => { setProfileMenuOpen(false); setNotifVariant(variant); setShowNotifications((v) => !v); }}
        className="relative rounded-xl p-2.5 text-gray-600 transition-all duration-200 hover:bg-blue-50 hover:text-[#0a2a5e]"
        aria-label="Notifications"
      >
        <FaBell className="text-lg" aria-hidden="true" />
        {notifUnreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {notifUnreadCount > 99 ? '99+' : notifUnreadCount}
          </span>
        )}
      </button>
      {showNotifications && notifVariant === variant && (
        <div className="fixed left-2 right-2 top-20 z-50 flex max-h-[70vh] w-auto max-w-[calc(100vw-16px)] origin-top-right flex-col rounded-2xl border border-gray-100 bg-white py-2 shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 sm:max-w-none">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2">
            <h3 className="text-sm font-semibold text-gray-900">Notifications</h3>
          </div>
          <NotificationSearchField value={notificationQuery} onChange={setNotificationQuery} />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {visibleNotifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <FaBell className="mx-auto mb-2 text-2xl text-gray-300" aria-hidden="true" />
                <p className="text-sm text-gray-500">{isSearching ? 'No matching notifications' : 'No notifications yet'}</p>
              </div>
            ) : (
              <NotificationDayGroups notifications={visibleNotifications}>
                {(notif) => (
                  <div
                    key={notif.id}
                    className={`cursor-pointer border-b border-gray-50 px-4 py-3 transition-colors hover:bg-gray-50 ${!notif.is_read ? 'bg-blue-50/60' : ''}`}
                    onClick={() => { if (!notif.is_read) markNotifAsRead(notif.id); }}
                  >
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900">{notif.title}</p>
                        <p className="mt-0.5 truncate text-xs text-gray-600">{notif.message || notif.body}</p>
                        {notif.created_at && (
                          <p className="mt-1 text-[10px] text-gray-400">
                            {new Date(notif.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </p>
                        )}
                      </div>
                      {!notif.is_read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[#0a2a5e]" />}
                    </div>
                    {notif.link && (
                      <div className="mt-2 flex justify-end">
                        <Link to={notif.link} onClick={(e) => { e.stopPropagation(); setShowNotifications(false); }} className="inline-flex items-center gap-1 rounded-lg bg-[#0a2a5e] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#123a7a]">
                          Take Action
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </NotificationDayGroups>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const helpLink = helpPath ? (
    <Link to={helpPath} aria-label="Help and support" className="shrink-0 rounded-xl p-2.5 text-gray-600 transition-all duration-200 hover:bg-blue-50 hover:text-[#0a2a5e]">
      <FaQuestionCircle className="text-lg" aria-hidden="true" />
    </Link>
  ) : null;

  return (
    <div className="staff-workspace min-h-screen bg-slate-50 lg:flex">
      {mobileOpen && (
        <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden" onClick={() => setMobileOpen(false)} />
      )}
      <aside
        id="dashboard-workspace-menu"
        aria-label={`${roleLabel || 'Dashboard'} menu`}
        className={`${mobileOpen ? 'fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw]' : 'hidden'} flex-col overflow-hidden bg-white/95 shadow-xl backdrop-blur lg:sticky lg:top-0 lg:z-0 lg:flex lg:h-screen lg:w-60 lg:max-w-none lg:shadow-lg`}
      >
        {sidebar}
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="staff-toolbar sticky top-0 z-30 hidden items-center gap-1 border-b border-gray-200 bg-white/95 px-6 py-2.5 shadow-sm backdrop-blur lg:flex">
          {searchForm('relative mr-auto min-w-[150px] max-w-xl flex-1', searchRef)}
          <div className="flex items-center gap-1">
            <HeadphoneSupportButton />
            {bell('desktop')}
            {helpLink}
          </div>
          {scopeLabel && (
            <div className="hidden shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 shadow-sm 2xl:flex" aria-label={`Current scope: ${scopeLabel}`} title={`Current scope: ${scopeLabel}`}>
              <FaGlobe aria-hidden="true" className="text-[#0a2a5e]" />
              <span className="max-w-[140px] truncate">{scopeLabel}</span>
              <FaChevronDown aria-hidden="true" className="text-[10px] text-slate-400" />
            </div>
          )}
          <div className="relative shrink-0" ref={profileMenuRef}>
            <button
              type="button"
              data-testid={tid('user-menu-button')}
              data-tour-id="header-user-menu"
              onClick={() => { setShowNotifications(false); setProfileMenuOpen((open) => !open); }}
              className="flex items-center gap-2.5 rounded-full border border-gray-200 bg-white py-1.5 pl-1.5 pr-3 text-left shadow-sm transition hover:bg-gray-50"
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              aria-label="Account menu"
            >
              <UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-xs shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" />
              <span className="hidden min-w-0 2xl:block">
                <span className="block max-w-[160px] truncate text-sm font-semibold text-gray-900">{displayName}</span>
                <span className="block max-w-[160px] truncate text-xs text-gray-500">{roleLabel}</span>
              </span>
              <FaChevronDown aria-hidden="true" className={`text-xs text-gray-500 transition-transform ${profileMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {profileMenuOpen && (
              <div data-testid={tid('user-menu-dropdown')} className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-gray-100 bg-white py-2 shadow-xl" role="menu">
                <div className="border-b border-gray-100 px-4 py-3">
                  <p className="truncate text-sm font-semibold text-gray-900">{displayName}</p>
                  {user?.email && <p className="truncate text-xs text-gray-500">{user.email}</p>}
                  {user?.user_type && <RoleBadge role={user.user_type} className="mt-2" />}
                </div>
                {profilePath && (
                  <NavLink to={profilePath} className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition hover:bg-gray-50 hover:text-gray-900" onClick={() => setProfileMenuOpen(false)} role="menuitem">
                    <FaUserCircle className="text-xs text-gray-500" aria-hidden="true" /> Profile
                  </NavLink>
                )}
                {identityPath && (
                  <NavLink to={identityPath} className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#0a2a5e] transition hover:bg-blue-50" onClick={() => setProfileMenuOpen(false)} role="menuitem">
                    <FaIdCard className="text-xs text-[#0a2a5e]" aria-hidden="true" /> My Staff Identity
                  </NavLink>
                )}
                {helpPath && (
                  <NavLink to={helpPath} className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition hover:bg-gray-50 hover:text-gray-900" onClick={() => setProfileMenuOpen(false)} role="menuitem">
                    <FaQuestionCircle className="text-xs text-gray-500" aria-hidden="true" /> Help and support
                  </NavLink>
                )}
                <button type="button" data-testid={tid('logout-button')} onClick={handleLogout} className="flex w-full items-center gap-2 border-t border-gray-100 px-4 py-2.5 text-left text-sm text-red-600 transition hover:bg-red-50" role="menuitem">
                  <FaSignOutAlt className="text-xs" aria-hidden="true" /> Logout
                </button>
              </div>
            )}
          </div>
        </header>

        <header className="staff-toolbar sticky top-0 z-30 border-b border-gray-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur lg:hidden">
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Open menu" aria-expanded={mobileOpen} aria-controls="dashboard-workspace-menu" className="rounded-lg border border-gray-200 bg-white p-2 text-gray-700 shadow-sm hover:bg-gray-50" onClick={() => setMobileOpen(true)}>
              <FaBars aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-sm font-semibold text-gray-900">{panelTitle || roleLabel}</p>
              <p className="truncate text-xs text-gray-500">{scopeLabel || displayName}</p>
            </div>
            <HeadphoneSupportButton compact />
            {bell('mobile')}
            {helpLink}
            {profilePath ? (
              <Link to={profilePath} aria-label={`Profile: ${displayName}`} className="shrink-0 rounded-full"><UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-xs shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" /></Link>
            ) : (
              <UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-xs shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" />
            )}
          </div>
          {searchForm('relative mt-3 w-full', null, 'Search this dashboard on mobile')}
        </header>

        <main ref={mainRef} className="staff-content min-w-0 flex-1">
          {!isOverview && (
            <div className="border-b border-slate-200/70 px-4 pt-3 sm:px-6">
              <BackToSuperAdminOverview to={homePath} currentLabel={breadcrumbLabel} />
            </div>
          )}
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  );
}

/**
 * Last-12-months series for DashboardKit's chart, bucketed only from real
 * rows the dashboard already loaded (months with no rows are a real 0).
 */
export const monthlySeries = (rows = [], dateOf, valueOf = () => 1) => {
  const now = new Date();
  const buckets = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (11 - i), 1);
    return {
      key: `${d.getFullYear()}-${d.getMonth()}`,
      label: d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
      value: 0,
    };
  });
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  (rows || []).forEach((row) => {
    const raw = dateOf(row);
    const d = raw ? new Date(raw) : null;
    if (!d || Number.isNaN(d.getTime())) return;
    const bucket = byKey.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (bucket) bucket.value += Number(valueOf(row)) || 0;
  });
  return buckets.map(({ label, value }) => ({ label, value }));
};
