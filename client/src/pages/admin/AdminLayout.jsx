import '../StaffWorkspace.css';
import { isTransportDashboard, TransportHeaderActions } from '../../components/admin/TransportWorkspace';
import { NotificationDayGroups, NotificationSearchField, useNotificationSearch } from '../../components/common/NotificationSearch';
import { collectDomDashboardSearchItems, mergeDashboardSearchResults, searchRegisteredDashboardItems } from '../../components/common/dashboardSearchIndex';
import AdminDashboardGate from '../../components/admin/AdminDashboardGate';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import HeadphoneSupportButton from '../../components/calls/HeadphoneSupportButton';
import api from '../../services/api';
import { playNotificationSound } from '../../utils/notificationSound';
import RoleBadge from '../../components/common/RoleBadge';
import UserAvatar from '../../components/common/UserAvatar';
import CommissionWithdrawalBanner from '../../components/admin/CommissionWithdrawalBanner';
import BackToSuperAdminOverview from '../../components/admin/BackToSuperAdminOverview';

import { useTranslation } from 'react-i18next';
import {
  FaTachometerAlt,
  FaUsers,
  FaHome,
  FaFileAlt,
  FaCheckCircle,
  FaEnvelope,
  FaShieldAlt,
  FaLock,
  FaSignOutAlt,
  FaMoneyBill,
  FaMapMarkerAlt,
  FaLifeRing,
  FaGlobe,
  FaTruck,
  FaSprayCan,
  FaChartLine,
  FaMusic,
  FaExclamationTriangle,
  FaBroadcastTower,
  FaClipboardList,
  FaStar,
  FaWallet,
  FaUniversity,
  FaHeadset,
  FaPhone,
  FaUserShield,
  FaUserCircle,
  FaChevronDown,
  FaBars,
  FaTimes,
  FaBell,
  FaIdCard,
  FaFilter,
  FaArrowUp,
  FaCalculator,
  FaWhatsapp,
  FaSearch,
  FaCog,
  FaChartBar,
  FaBullhorn,
  FaCreditCard,
  FaTools,
  FaUserFriends,
} from 'react-icons/fa';

const scrollDashboardToTarget = (hash = '', scrollContainer = null, behavior = 'smooth') => {
  if (typeof window === 'undefined') return;
  const scrollBehavior = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : behavior;

  window.setTimeout(() => {
    if (hash) {
      const target = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (target) {
        target.scrollIntoView({ behavior: scrollBehavior, block: 'start' });
        return;
      }
    }

    if (scrollContainer?.scrollTo) {
      scrollContainer.scrollTo({ top: 0, left: 0, behavior: scrollBehavior });
    }

    window.scrollTo({ top: 0, left: 0, behavior: scrollBehavior });
  }, 0);
};

const getNotificationAction = (link) => {
  if (!link) return { icon: FaIdCard, labelKey: 'take_action' };
  const l = link.toLowerCase();
  if (l.includes('/verification-status')) return { icon: FaIdCard, labelKey: 'verify_now' };
  if (l.includes('tab=verifications')) return { icon: FaCheckCircle, labelKey: 'review_submission' };
  if (l.includes('support') || l.includes('ticket') || l.includes('escalation')) return { icon: FaHeadset, labelKey: 'view_ticket' };
  if (l.includes('refund')) return { icon: FaExclamationTriangle, labelKey: 'view_refund' };
  if (l.includes('/dashboard')) return { icon: FaHome, labelKey: 'go_to_dashboard' };
  return { icon: FaIdCard, labelKey: 'take_action' };
};

const AdminLayoutContent = () => {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const role = (user?.user_type || '').trim().toLowerCase();

  // TEMP default values (until backend supplies them)
  const riskScore = user?.riskScore || 0;
  const ledgerIntegrity = user?.ledgerIntegrity ?? true;
  const isSuperSupportAdmin = role === 'super_support_admin';
  const isStateAdmin = role === 'state_admin';
  const isCoreAdmin = ['admin', 'lga_admin'].includes(role);
  const isZonalAdmin = role === 'zonal_admin';
  const isSuperAdmin = role === 'super_admin';
  const isFinancialAdmin = role === 'financial_admin';
  const isLgaFinancialAdmin = role === 'lga_financial_admin';
  const isZonalFinancialAdmin = role === 'zonal_financial_admin';
  const isSuperFinancialAdmin = role === 'super_financial_admin';
  const isStateFinancialAdmin = role === 'state_financial_admin';
  const isLgaSupportAdmin = role === 'lga_support_admin';
  const isStateSupportAdmin = role === 'state_support_admin';
  const isZonalSupportAdmin = role === 'zonal_support_admin';
  const isRecruitmentAdmin = role === 'recruitment_admin' || user?.is_recruitment_admin === true;
  const isFumigationAdmin = ['fumigation_admin', 'lga_fumigation_admin', 'state_fumigation_admin', 'zonal_fumigation_admin', 'super_fumigation_admin'].includes(role);
  const isTransportationAdmin = ['transportation_admin', 'lga_transportation_admin', 'state_transportation_admin', 'zonal_transportation_admin', 'super_transportation_admin'].includes(role);
  const isStateScopedAdmin = [
    'state_admin',
    'state_financial_admin',
    'state_support_admin',
    'state_lawyer',
    'state_transportation_admin',
    'state_fumigation_admin',
    'admin',
    'lga_admin',
    'lga_support_admin',
    'lga_financial_admin',
    'lga_transportation_admin',
    'lga_fumigation_admin',
  ].includes(role);
  const isZonalScopedAdmin = [
    'zonal_admin',
    'zonal_financial_admin',
    'zonal_support_admin',
    'zonal_transportation_admin',
    'zonal_fumigation_admin',
  ].includes(role);
  const assignedStateLabel = user?.assigned_state || 'Not Assigned';
  const assignedLgaLabel = user?.assigned_city || '';
  const assignedZoneLabel = user?.assigned_zone || 'Not Assigned';
  const fumigationBasePath = role === 'super_fumigation_admin'
    ? '/admin/fumigation-cleaning/super'
    : role === 'zonal_fumigation_admin'
    ? '/admin/fumigation-cleaning/zonal'
    : role === 'state_fumigation_admin'
    ? '/admin/fumigation-cleaning/state'
    : '/admin/fumigation-cleaning';
  const transportationBasePath = role === 'super_transportation_admin'
    ? '/super-admin/transportation'
    : role === 'zonal_transportation_admin'
    ? '/admin/transportation/zonal'
    : role === 'state_transportation_admin'
    ? '/admin/transportation/state'
    : '/admin/transportation';
  const [liveBadges, setLiveBadges] = useState({
    pendingVerifications: 0,
    pendingAdminApprovals: 0,
    pendingSupportQueue: 0,
    pendingWithdrawals: 0,
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [navSearchQuery, setNavSearchQuery] = useState('');
  const [globalResults, setGlobalResults] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const searchSeqRef = useRef(0);
  const sidebarRef = useRef(null);
  const searchInputRef = useRef(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const mainContentRef = useRef(null);
  const previousRouteRef = useRef('');
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const { query: notificationQuery, setQuery: setNotificationQuery, visibleNotifications, isSearching } = useNotificationSearch(notifications, showNotifications);
  const [notifUnreadCount, setNotifUnreadCount] = useState(0);
  const [notifUnreadMessages, setNotifUnreadMessages] = useState(0);
  const [selectedNotification, setSelectedNotification] = useState(null);
  const notifRef = useRef(null);
  const notifRefMobile = useRef(null);
  const notifDropdownRef = useRef(null);
  const prevUnreadRef = useRef(0);

  useEffect(() => {
    setMobileSidebarOpen(false);
    setProfileMenuOpen(false);
    setNavSearchQuery('');
  }, [location.pathname, location.search]);

  useEffect(() => {
    const routeKey = `${location.pathname}${location.search}${location.hash}`;
    if (previousRouteRef.current === routeKey) return;

    previousRouteRef.current = routeKey;

    // Super-admin uses its own tab-based scrolling via loadTab shortcuts
    if (!location.hash && location.pathname === '/super-admin') return;

    scrollDashboardToTarget(location.hash, mainContentRef.current);
  }, [location.hash, location.pathname, location.search]);

  // Header search scoped to THIS dashboard only: its own pages + records,
  // no universal/outside results and no outside fallback endpoints.
  const searchScope = (() => {
    const path = location.pathname;
    if (path.includes('transportation')) return 'transportation';
    if (path.includes('fumigation')) return 'fumigation';
    if (path.includes('support-dashboard')) return 'support';
    if (path.includes('financial-dashboard')) return 'financial';
    if (path.includes('recruitment')) return 'recruitment';
    if (path.includes('seo')) return 'seo';
    if (path.startsWith('/super-admin')) return 'super_admin';
    if (path === '/admin') return role === 'state_admin' || role === 'zonal_admin' ? 'state_admin' : 'admin';
    if (/transportation/.test(role)) return 'transportation';
    if (/fumigation/.test(role)) return 'fumigation';
    if (/support/.test(role)) return 'support';
    if (/financial/.test(role)) return 'financial';
    if (/recruitment/.test(role)) return 'recruitment';
    if (/seo/.test(role)) return 'seo';
    if (role === 'super_admin') return 'super_admin';
    return 'admin';
  })();
  useEffect(() => {
    const query = navSearchQuery.trim().toLowerCase();
    if (query.length < 2) { setGlobalResults([]); setSearchOpen(false); return undefined; }
    setSearchLoading(true);
    setSearchError(false);
    setSearchOpen(true);
    const seq = ++searchSeqRef.current;
    // This dashboard's own pages only: sidebar links + links staying on
    // this dashboard path (its tabs/cards), never outside destinations.
    const pageResults = Array.from(document.querySelectorAll('aside a[href], main a[href]'))
      .map((a) => ({ label: (a.textContent || '').trim().replace(/\s+/g, ' '), href: a.getAttribute('href') }))
      .filter((item) => {
        if (!item.label || !item.href || !item.label.toLowerCase().includes(query)) return false;
        try {
          const url = new URL(item.href, window.location.origin);
          return url.pathname === location.pathname
            || (searchScope === 'super_admin' && url.pathname.startsWith('/super-admin'))
            || (searchScope === 'transportation' && url.pathname.includes('transportation'))
            || (searchScope === 'fumigation' && url.pathname.includes('fumigation'));
        } catch { return false; }
      })
      .filter((item, i, arr) => arr.findIndex((x) => x.href === item.href && x.label === item.label) === i)
      .slice(0, 6)
      .map((item) => ({ type: 'page', id: item.href, title: item.label, subtitle: 'This dashboard', path: item.href }));
    // This dashboard's own cards/sections first (typing a card label
    // finds the card; clicking the result opens its details).
    const localResults = mergeDashboardSearchResults(
      [...searchRegisteredDashboardItems(query), ...collectDomDashboardSearchItems(query)],
      pageResults,
    );
    setGlobalResults(localResults);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/search', { params: { q: navSearchQuery.trim(), scope: searchScope, base: location.pathname } });
        if (seq !== searchSeqRef.current) return;
        setGlobalResults(mergeDashboardSearchResults(localResults, res.data?.data?.results || []));
        setSearchOpen(true);
      } catch {
        if (seq === searchSeqRef.current) { if (!localResults.length) setSearchError(true); setSearchOpen(true); }
      }
      finally { if (seq === searchSeqRef.current) setSearchLoading(false); }
    }, 300);
    return () => clearTimeout(timer);
  }, [navSearchQuery, location.pathname, searchScope]);

  // Cmd/Ctrl+K focuses the header search (mockup command-K hint).
  useEffect(() => {
    const handleSearchShortcut = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    document.addEventListener('keydown', handleSearchShortcut);
    return () => document.removeEventListener('keydown', handleSearchShortcut);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!user?.id) return undefined;

    let isCancelled = false;

    const loadBadges = async () => {
      const next = {
        pendingVerifications: 0,
        pendingAdminApprovals: 0,
        pendingSupportQueue: 0,
        pendingWithdrawals: 0,
      };

      if (isCoreAdmin) {
        try {
          const statsRes = await api.get('/admin/stats');
          next.pendingVerifications = Number(statsRes.data?.data?.pendingVerifications || 0);
        } catch {
          // Ignore badge load failures.
        }
      }

      if (isSuperAdmin) {
        try {
          const pendingAdminsRes = await api.get('/super/pending-admins');
          next.pendingAdminApprovals = Array.isArray(pendingAdminsRes.data?.data)
            ? pendingAdminsRes.data.data.length
            : 0;
        } catch {
          // Ignore badge load failures.
        }

        try {
          const verificationsRes = await api.get('/super/verifications', {
            params: { status: 'pending', page: 1, limit: 1 },
          });
          const records = verificationsRes.data?.data || verificationsRes.data?.verifications || [];
          next.pendingVerifications = Number(
            verificationsRes.data?.pagination?.total ?? (Array.isArray(records) ? records.length : 0),
          ) || 0;
        } catch {
          // Ignore badge load failures.
        }

        try {
          const supportRes = await api.get('/support/governance/summary');
          next.pendingSupportQueue = Number(supportRes.data?.data?.summary?.active_tickets || 0);
        } catch {
          // Ignore badge load failures.
        }
      }

      if (isStateSupportAdmin) {
        try {
          const queueRes = await api.get('/state-migrations/support/queue?stage=incoming&status=pending');
          next.pendingSupportQueue = Array.isArray(queueRes.data?.data)
            ? queueRes.data.data.length
            : 0;
        } catch {
          // Ignore badge load failures.
        }
      }

      if (isStateAdmin || isStateFinancialAdmin) {
        try {
          const withdrawalsRes = await api.get('/state-admin/withdrawals');
          const rows = withdrawalsRes.data?.data?.withdrawals || [];
          next.pendingWithdrawals = rows.filter((row) => String(row.status || '').toLowerCase() === 'pending').length;
        } catch {
          // Ignore badge load failures.
        }
      }

      if (!isCancelled) {
        setLiveBadges(next);
      }
    };

    loadBadges();
    const intervalId = setInterval(loadBadges, 30000);

    return () => {
      isCancelled = true;
      clearInterval(intervalId);
    };
  }, [
    isCoreAdmin,
    isSuperAdmin,
    isStateSupportAdmin,
    isStateAdmin,
    isStateFinancialAdmin,
    user?.id,
  ]);

  const fetchNotifications = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await api.get('/notifications', { params: { limit: 10 } });
      if (res.data?.success) setNotifications(res.data.data || []);
    } catch {}
    try {
      const countRes = await api.get('/notifications/unread/count');
      if (countRes.data?.success) setNotifUnreadCount(Number(countRes.data?.data?.unread_count || 0));
    } catch {}
  }, [user?.id]);

  const fetchUnreadMessages = useCallback(async () => {
    if (!user?.id) return;
    try {
      const unreadRes = await api.get('/messages/unread/count');
      setNotifUnreadMessages(Number(unreadRes.data?.data?.unread_count || 0));
    } catch {}
  }, [user?.id]);

  useEffect(() => {
    fetchNotifications();
    fetchUnreadMessages();
    const intervalId = setInterval(() => {
      fetchNotifications();
      fetchUnreadMessages();
    }, 30000);
    return () => clearInterval(intervalId);
  }, [fetchNotifications, fetchUnreadMessages]);

  useEffect(() => {
    if (notifUnreadCount > prevUnreadRef.current) {
      playNotificationSound();
    }
    prevUnreadRef.current = notifUnreadCount;
  }, [notifUnreadCount]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        notifRef.current && !notifRef.current.contains(e.target) &&
        notifRefMobile.current && !notifRefMobile.current.contains(e.target) &&
        notifDropdownRef.current && !notifDropdownRef.current.contains(e.target)
      ) setShowNotifications(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const markNotifAsRead = async (notifId) => {
    try {
      await api.patch(`/notifications/${notifId}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n)));
      setNotifUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {}
  };

  const markAllNotifsAsRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setNotifUnreadCount(0);
    } catch {}
  };

  const badgePill = (count, tone = 'red') => {
    if (!count || count < 1) return null;
    const toneClass = tone === 'amber'
      ? 'bg-amber-400 text-amber-950'
      : tone === 'blue'
      ? 'bg-blue-500 text-white'
      : tone === 'green'
      ? 'bg-emerald-500 text-white'
      : tone === 'grey'
      ? 'bg-slate-200 text-slate-700'
      : 'bg-red-500 text-white';

    return (
      <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold ${toneClass}`}>
        {count > 99 ? '99+' : count}
      </span>
    );
  };

  const roleTheme = isStateAdmin || isStateFinancialAdmin
    ? {
        sidebarBg: 'from-[#0a2a5e] to-[#123a7a]',
        activeNav: 'bg-[#0a2a5e] text-white',
        hoverNav: 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]',
        mainBg: 'bg-slate-50',
        panelTitle: 'State Admin Console',
      }
    : isLgaSupportAdmin || isStateSupportAdmin || isZonalSupportAdmin
    ? {
        sidebarBg: 'from-[#0a2a5e] to-[#123a7a]',
        activeNav: 'bg-[#0a2a5e] text-white',
        hoverNav: 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]',
        mainBg: 'bg-slate-50',
        panelTitle: isLgaSupportAdmin
          ? 'LGA Support Console'
          : isZonalSupportAdmin
          ? 'Zonal Support Console'
          : 'State Support Console',
      }
    : isFinancialAdmin || isLgaFinancialAdmin || isZonalFinancialAdmin
    ? {
        sidebarBg: 'from-[#0a2a5e] to-[#123a7a]',
        activeNav: 'bg-[#0a2a5e] text-white',
        hoverNav: 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]',
        mainBg: 'bg-slate-50',
        panelTitle: isLgaFinancialAdmin
          ? 'LGA Finance Console'
          : isZonalFinancialAdmin
          ? 'Zonal Finance Console'
          : 'Financial Admin Console',
      }
    : isFumigationAdmin
    ? {
        sidebarBg: 'from-[#0a2a5e] to-[#123a7a]',
        activeNav: 'bg-[#0a2a5e] text-white',
        hoverNav: 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]',
        mainBg: 'bg-slate-50',
        panelTitle: role === 'lga_fumigation_admin'
          ? 'LGA Fumigation Console'
          : role === 'state_fumigation_admin'
          ? 'State Fumigation Console'
          : role === 'zonal_fumigation_admin'
          ? 'Zonal Fumigation Console'
          : role === 'super_fumigation_admin'
          ? 'Super Fumigation Console'
          : 'Fumigation Admin',
      }
    : isTransportationAdmin
    ? {
        sidebarBg: 'from-[#0a2a5e] to-[#123a7a]',
        activeNav: 'bg-[#0a2a5e] text-white',
        hoverNav: 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]',
        mainBg: 'bg-slate-50',
        panelTitle: role === 'lga_transportation_admin'
          ? 'LGA Transportation Console'
          : role === 'state_transportation_admin'
          ? 'State Transportation Console'
          : role === 'zonal_transportation_admin'
          ? 'Zonal Transportation Console'
          : role === 'super_transportation_admin'
          ? 'Super Transportation Console'
          : 'Transportation Admin',
      }
    : isRecruitmentAdmin
    ? {
        sidebarBg: 'from-[#0a2a5e] to-[#123a7a]',
        activeNav: 'bg-[#0a2a5e] text-white',
        hoverNav: 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]',
        mainBg: 'bg-slate-50',
        panelTitle: 'Recruitment Admin Console',
      }
    : {
        sidebarBg: 'from-[#0a2a5e] to-[#123a7a]',
        activeNav: 'bg-[#0a2a5e] text-white',
        hoverNav: 'text-slate-700 hover:bg-blue-50 hover:text-[#0a2a5e]',
        mainBg: 'bg-slate-50',
        panelTitle: isZonalAdmin ? 'Zonal Admin Console' : isCoreAdmin ? 'LGA Admin Console' : 'Admin Portal',
      };

  const roleLabel = (role === 'admin' || role === 'lga_admin')
    ? 'LGA Admin'
    : role
      ? role.split('_').map((word) => (word === 'lga' ? 'LGA' : word.charAt(0).toUpperCase() + word.slice(1))).join(' ')
      : 'Administrator';
  const displayName = user?.full_name?.trim() || roleLabel;
  const isNationalScope = isSuperAdmin || role.startsWith('super_');
  const scopeLabel = isNationalScope
    ? 'Nigeria'
    : isZonalScopedAdmin
      ? (assignedZoneLabel !== 'Not Assigned' ? assignedZoneLabel : 'Nigeria')
      : isStateScopedAdmin
        ? (assignedStateLabel !== 'Not Assigned' ? assignedStateLabel : 'Nigeria')
        : 'Nigeria';
  const coverageSubtitle = isNationalScope
    ? 'All regions active'
    : isZonalScopedAdmin && assignedZoneLabel !== 'Not Assigned'
      ? `${assignedZoneLabel} zone active`
      : isStateScopedAdmin && assignedStateLabel !== 'Not Assigned'
        ? `${assignedStateLabel}${assignedLgaLabel ? `, ${assignedLgaLabel}` : ''} active`
        : 'Your coverage area active';

  const handleLogout = () => {
    setProfileMenuOpen(false);
    logout();
    navigate('/login');
  };

  const navItem = ({ isActive }) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      isActive
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

  const navItemFor = (active) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      active ? roleTheme.activeNav : roleTheme.hoverNav
    }`;
  // Tenants maps to the existing Users destination with a tenant marker; there is
  // no separate tenants tab/route and the users pages do not read user_type yet,
  // so the marker only drives which of Tenants/Users is highlighted.
  const tenantViewActive = new URLSearchParams(location.search).get('user_type') === 'tenant';
  const shellBase = location.pathname.startsWith('/super-admin/transportation')
    ? '/super-admin/transportation'
    : location.pathname.startsWith('/super-admin') ? '/super-admin' : '/admin';
  const messagesNavLink = (
    <NavLink to={`${shellBase}/messages`} className={navItem} data-tour-id="sidebar-messages">
      <FaEnvelope className="mr-3 shrink-0" />
      Messages
      {badgePill(notifUnreadMessages)}
    </NavLink>
  );
  const settingsNavLink = (
    <NavLink to={`${shellBase}/profile`} className={navItem} data-tour-id="sidebar-settings">
      <FaUserCircle className="mr-3 shrink-0" />
      Profile
    </NavLink>
  );

  const supportTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const superAdminTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const isSuperAdminOverview =
    location.pathname === '/super-admin' && superAdminTab === 'overview';
  const supportDashboardPath = isSuperSupportAdmin
    ? '/admin/super-support-dashboard'
    : isZonalSupportAdmin
    ? '/admin/zonal-support-dashboard'
    : isStateSupportAdmin
    ? '/admin/state-support-dashboard'
    : '/admin/lga-support-dashboard';
  const supportNavItem = (tab, path = supportDashboardPath) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      location.pathname === path && supportTab === tab
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

        const isSuperAdminNavActive = (tab) =>
      (location.pathname === '/super-admin' && superAdminTab === tab) ||
      (location.pathname === '/super-admin/transportation' && tab === 'transportation') ||
      (location.pathname === '/super-admin/fumigation-cleaning' && tab === 'fumigation-cleaning') ||
      (location.pathname === '/super-admin' && tab === 'admin_monitor' && superAdminTab === 'admin_monitor');

    const superAdminNavItem = (tab) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      isSuperAdminNavActive(tab)
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

    const superAdminFeaturedNavItem = (tab) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium border transition-colors ${
      isSuperAdminNavActive(tab)
        ? `${roleTheme.activeNav} border-transparent`
        : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
    }`;
    const superFinancialPanel = new URLSearchParams(location.search).get('panel') || 'overview';
  const superFinancialNavItem = (panel) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      location.pathname === '/admin/super-financial-dashboard' && superFinancialPanel === panel
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

    const financialTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const financialNavItem = (tab) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      location.pathname === '/admin/financial-dashboard' && financialTab === tab
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

  const stateOpsTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const stateOpsNavItem = (tab) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      location.pathname === '/admin' && stateOpsTab === tab
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

  const transportationTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const transportationNavItem = (tab) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      location.pathname === transportationBasePath && transportationTab === tab
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

  const recruitmentTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const recruitmentNavItem = (tab) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      location.pathname === '/admin/recruitment' && recruitmentTab === tab
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

  const fumigationTab = new URLSearchParams(location.search).get('tab') || 'overview';
  const fumigationNavItem = (tab) =>
    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
      location.pathname === fumigationBasePath && fumigationTab === tab
        ? roleTheme.activeNav
        : roleTheme.hoverNav
    }`;

  // Breadcrumb back-to-overview: one consistent placement for every role.
  const overviewPath = location.pathname.startsWith('/super-admin/transportation')
    ? '/super-admin/transportation?tab=overview'
    : isSuperAdmin
    ? '/super-admin?tab=overview'
    : isSuperSupportAdmin || isLgaSupportAdmin || isStateSupportAdmin || isZonalSupportAdmin
    ? `${supportDashboardPath}?tab=overview`
    : isRecruitmentAdmin
    ? '/admin/recruitment?tab=overview'
    : isFumigationAdmin
    ? `${fumigationBasePath}?tab=overview`
    : isTransportationAdmin
    ? `${transportationBasePath}?tab=overview`
    : isSuperFinancialAdmin
    ? '/admin/super-financial-dashboard?panel=overview'
    : isZonalFinancialAdmin
    ? '/admin/zonal-financial-dashboard'
    : isFinancialAdmin || isLgaFinancialAdmin || isStateFinancialAdmin
    ? '/admin/financial-dashboard?tab=overview'
    : '/admin?tab=overview';
  const overviewBasePath = overviewPath.split('?')[0];
  const currentTabParam = new URLSearchParams(location.search).get('tab')
    || new URLSearchParams(location.search).get('panel');
  const isOverviewPage = location.pathname === overviewBasePath
    && (!currentTabParam || currentTabParam === 'overview');
  const breadcrumbLabel = (() => {
    const segments = location.pathname.split('/').filter(Boolean);
    const lastSegment = segments[segments.length - 1];
    const raw = currentTabParam && currentTabParam !== 'overview'
      ? currentTabParam
      : (/^\d+$/.test(lastSegment || '') || (lastSegment || '').length > 24)
        ? segments[segments.length - 2]
        : lastSegment;
    if (!raw || raw === 'admin' || raw === 'super-admin') return null;
    return raw.replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
  })();

  // One global header search, rendered in both the desktop and mobile
  // headers (same state/results; only the desktop input takes Cmd/Ctrl+K).
  const renderGlobalSearch = (mobile = false) => (
          <form
            role="search"
            className={mobile ? "relative w-full" : "relative mr-auto min-w-[150px] flex-1 max-w-xl"}
            onSubmit={(event) => {
              event.preventDefault();
              const topResult = globalResults[0];
              if (navSearchQuery.trim() && topResult) {
                setSearchOpen(false);
                setNavSearchQuery('');
                if (typeof topResult.open === 'function') topResult.open();
                else if (topResult.path) navigate(topResult.path);
              }
            }}
          >
            <FaSearch aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400" />
            <input
              ref={mobile ? undefined : searchInputRef}
              type="search"
              value={navSearchQuery}
              onChange={(event) => setNavSearchQuery(event.target.value)}
              onFocus={() => { if (navSearchQuery.trim().length >= 2) setSearchOpen(true); }}
              onKeyDown={(event) => { if (event.key === 'Escape') setNavSearchQuery(''); }}
              placeholder="Search this dashboard..."
              aria-keyshortcuts="Meta+K Control+K"
              aria-label="Search this dashboard"
              className="w-full rounded-full border border-slate-200 bg-white py-2.5 pl-10 pr-16 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#0a2a5e] focus:ring-2 focus:ring-blue-100"
            />
            <kbd aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">⌘K</kbd>
            {searchOpen && navSearchQuery.trim().length >= 2 && (
              <div className="absolute left-0 right-0 top-full z-50 mt-2 max-h-96 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
                {searchLoading && <p className="px-4 py-3 text-sm text-slate-500">Searching…</p>}
                {!searchLoading && searchError && globalResults.length === 0 && <p className="px-4 py-3 text-sm text-red-600">Search is unavailable right now. Please try again.</p>}
                {!searchLoading && !searchError && globalResults.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">No results for “{navSearchQuery.trim()}”</p>}
                {globalResults.map((r) => (
                  <button key={`${r.type}-${r.id}`} type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-blue-50"
                    onClick={() => { setSearchOpen(false); setNavSearchQuery(''); if (typeof r.open === 'function') r.open(); else if (r.path) navigate(r.path); }}>
                    <span className="shrink-0 rounded-full bg-[#0a2a5e] px-2 py-0.5 text-[10px] font-bold uppercase text-white">{r.type}</span>
                    <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900">{r.title}</span>
                    <span className="block truncate text-xs text-slate-500">{r.subtitle}</span></span>
                  </button>
                ))}
              </div>
            )}
          </form>
  );

  return (
    <div className={`staff-workspace min-h-screen ${roleTheme.mainBg} lg:flex`}>
      {mobileSidebarOpen && (
        <button
          type="button"
          aria-label="Close admin menu"
          className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        ref={sidebarRef}
        id="admin-workspace-menu"
        aria-label="Administration menu"
        className={`${mobileSidebarOpen ? 'fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw]' : 'hidden'} flex-col overflow-hidden bg-white/95 shadow-xl backdrop-blur lg:sticky lg:top-0 lg:z-0 lg:flex lg:h-screen lg:w-60 lg:max-w-none lg:shadow-lg`}
      >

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
              <span className="mt-1.5 inline-flex items-center rounded-full border border-blue-100 bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#0a2a5e]">{roleLabel}</span>
              {isStateScopedAdmin && (
                <div className="mt-2 inline-flex max-w-full items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
                  <span className="truncate">Scope: {assignedStateLabel}{assignedLgaLabel ? `, ${assignedLgaLabel}` : ''}</span>
                </div>
              )}
              {isZonalScopedAdmin && (
                <div className="mt-2 inline-flex max-w-full items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
                  <span className="truncate">Zone: {assignedZoneLabel}</span>
                </div>
              )}
            </div>
            <button type="button" aria-label="Close admin menu" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-700 lg:hidden" onClick={() => setMobileSidebarOpen(false)}><FaTimes /></button>
          </div>
        </div>

                <nav
                  className="min-h-0 flex-1 overflow-y-auto px-3 py-2 space-y-3"
                  onClick={(event) => {
                    if (event.target.closest('a')) {
                      setMobileSidebarOpen(false);
                      scrollDashboardToTarget('', mainContentRef.current);
                    }
                  }}
                >

          {/* SUPER SUPPORT */}
          {isSuperSupportAdmin && (
            <div>
              
              <div className="space-y-1">
                <NavLink to="/admin/super-support-dashboard?tab=overview" className={() => supportNavItem('overview')}>
                  <FaGlobe className="mr-3" />
                  Customer Support
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=queue" className={() => supportNavItem('queue')}>
                  <FaMapMarkerAlt className="mr-3" />
                  Migration Queue
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=property_requests" className={() => supportNavItem('property_requests')}>
                  <FaHome className="mr-3" />
                  Property Requests
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=audit" className={() => supportNavItem('audit')}>
                  <FaShieldAlt className="mr-3" />
                  Audit Trail
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=tickets" className={() => supportNavItem('tickets')}>
                  <FaLifeRing className="mr-3" />
                  Support Tickets
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=escalations" className={() => supportNavItem('escalations')}>
                  <FaArrowUp className="mr-3" />
                  Escalations
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=alerts" className={() => supportNavItem('alerts')}>
                  <FaEnvelope className="mr-3" />
                  Alerts
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=reports" className={() => supportNavItem('reports')}>
                  <FaFileAlt className="mr-3" />
                  Reports
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=voice" className={() => supportNavItem('voice')}>
                  <FaPhone className="mr-3" />
                  Voice Desk
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=voice_ops" className={() => supportNavItem('voice_ops')}>
                  <FaHeadset className="mr-3" />
                  Voice Ops
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=lawyers" className={() => supportNavItem('lawyers')}>
                  <FaUserShield className="mr-3" />
                  Lawyer Directory
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=pool" className={() => supportNavItem('pool')}>
                  <FaUsers className="mr-3" />
                  Admin Pool
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=activity" className={() => supportNavItem('activity')}>
                  <FaChartLine className="mr-3" />
                  Activity
                </NavLink>

                <NavLink to="/admin/super-support-dashboard?tab=settings" className={() => supportNavItem('settings')}>
                  <FaCog className="mr-3" />
                  Settings
                </NavLink>

              </div>
            </div>
          )}

          {/* SUPER ADMIN */}
          {isSuperAdmin && (
            <div>
              <div className="space-y-1">
                <NavLink to="/super-admin?tab=overview" className={() => superAdminNavItem('overview')}>
                  <FaTachometerAlt className="mr-3" />
                  Overview
                </NavLink>

                <NavLink to="/super-admin?tab=properties" className={() => superAdminNavItem('properties')}>
                  <FaHome className="mr-3" />
                  Properties
                </NavLink>

                <NavLink to="/super-admin?tab=users&user_type=tenant" className={() => navItemFor(location.pathname === '/super-admin' && superAdminTab === 'users' && tenantViewActive)}>
                  <FaUserFriends className="mr-3 shrink-0" />
                  Tenants
                </NavLink>

                <NavLink to="/super-admin?tab=users" className={() => navItemFor(location.pathname === '/super-admin' && superAdminTab === 'users' && !tenantViewActive)}>
                  <FaUsers className="mr-3" />
                  Users
                </NavLink>

                <NavLink to="/super-admin?tab=bank_transfers" className={() => superAdminNavItem('bank_transfers')}>
                  <FaCreditCard className="mr-3 shrink-0" />
                  Bank Transfers
                </NavLink>

                <NavLink to="/super-admin/fumigation-cleaning" className={() => superAdminNavItem('fumigation-cleaning')}>
                  <FaSprayCan className="mr-3 shrink-0" />
                  Fumigation & Cleaning
                </NavLink>

                {messagesNavLink}

                <NavLink to="/super-admin?tab=reports" className={() => superAdminNavItem('reports')}>
                  <FaChartBar className="mr-3 shrink-0" />
                  Reports
                </NavLink>

                <NavLink to="/super-admin?tab=flags" className={() => superAdminNavItem('flags')}>
                  <FaCog className="mr-3 shrink-0" />
                  Flags
                </NavLink>
              </div>
              <p className="px-4 pb-1 pt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">More tools</p>
              <div className="space-y-1">
                <NavLink to="/super-admin?tab=pending_approvals" className={() => superAdminNavItem('pending_approvals')}>
                  <FaCheckCircle className="mr-3 shrink-0" />
                  Approvals
                  {badgePill(liveBadges.pendingAdminApprovals, 'green')}
                </NavLink>

                <NavLink to="/super-admin?tab=property_requests" className={() => superAdminNavItem('property_requests')}>
                  <FaClipboardList className="mr-3" />
                  Listings Review
                </NavLink>

                <NavLink to="/super-admin?tab=broadcast" className={() => superAdminNavItem('broadcast')}>
                  <FaBullhorn className="mr-3 shrink-0" />
                  Broadcasts
                </NavLink>

                <NavLink to="/super-admin?tab=analytics" className={() => superAdminNavItem('analytics')}>
                  <FaChartLine className="mr-3 shrink-0" />
                  Analytics
                </NavLink>

                <NavLink to="/super-admin?tab=verifications" className={() => superAdminNavItem('verifications')}>
                  <FaShieldAlt className="mr-3 shrink-0" />
                  Verifications
                  {badgePill(liveBadges.pendingVerifications, 'amber')}
                </NavLink>

                <NavLink to="/super-admin/support-governance?tab=overview" className={navItem}>
                  <FaHeadset className="mr-3 shrink-0" />
                  Support Tickets
                  {badgePill(liveBadges.pendingSupportQueue, 'grey')}
                </NavLink>

                <NavLink to="/super-admin?tab=staff_identity" className={() => superAdminNavItem('staff_identity')}>
                  <FaIdCard className="mr-3" />
                  Staff Identity Management
                </NavLink>

                <NavLink to="/super-admin?tab=admin" className={() => superAdminNavItem('admin')}>
                  <FaUsers className="mr-3" />
                  Admin Accounts
                </NavLink>

                <NavLink to="/super-admin?tab=admin_monitor" className={() => superAdminNavItem('admin_monitor')}>
                  <FaUserShield className="mr-3" />
                  Admin Monitor
                </NavLink>

                <NavLink to="/super-admin?tab=platform_agents" className={() => superAdminNavItem('platform_agents')}>
                  <FaUsers className="mr-3" />
                  Platform Agents
                </NavLink>

                <NavLink to="/super-admin?tab=platform_lawyers" className={() => superAdminNavItem('platform_lawyers')}>
                  <FaUsers className="mr-3" />
                  Platform Lawyers
                </NavLink>

                <NavLink to="/super-admin?tab=lawyer_invites" className={() => superAdminNavItem('lawyer_invites')}>
                  <FaEnvelope className="mr-3" />
                  Lawyer Invites
                </NavLink>

                <NavLink to="/super-admin?tab=lawyer_activity" className={() => superAdminNavItem('lawyer_activity')}>
                  <FaFileAlt className="mr-3" />
                  Lawyer Activity
                </NavLink>

                <NavLink
                  to="/admin/super-support-dashboard?tab=voice"
                  className={() =>
                    `flex min-h-10 items-center gap-1 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname.startsWith('/admin/super-support-dashboard')
                        ? roleTheme.activeNav
                        : roleTheme.hoverNav
                    }`
                  }
                >
                  <FaPhone className="mr-3" />
                  Support &amp; Voice
                </NavLink>

                <NavLink to="/super-admin?tab=pricing" className={() => superAdminNavItem('pricing')}>
                  <FaMoneyBill className="mr-3" />
                  Pricing
                </NavLink>

                <NavLink to="/super-admin?tab=bank_accounts" className={() => superAdminNavItem('bank_accounts')}>
                  <FaUniversity className="mr-3" />
                  Bank Accounts
                </NavLink>

                <NavLink to="/super-admin?tab=commission_config" className={() => superAdminNavItem('commission_config')}>
                  <FaMoneyBill className="mr-3" />
                  Commission Config
                </NavLink>

                <NavLink to="/super-admin?tab=ad_spaces" className={() => superAdminNavItem('ad_spaces')}>
                  <FaBroadcastTower className="mr-3" />
                  Ad Spaces
                </NavLink>

                <NavLink to="/super-admin?tab=email_marketing" className={() => superAdminNavItem('email_marketing')}>
                  <FaEnvelope className="mr-3" />
                  Email Marketing
                </NavLink>

                <NavLink to="/super-admin?tab=sms_marketing" className={() => superAdminNavItem('sms_marketing')}>
                  <FaPhone className="mr-3" />
                  SMS Marketing
                </NavLink>

                <NavLink to="/super-admin?tab=whatsapp_marketing" className={() => superAdminNavItem('whatsapp_marketing')}>
                  <FaWhatsapp className="mr-3" />
                  WhatsApp Marketing
                </NavLink>

                <NavLink to="/super-admin?tab=platform_ratings" className={() => superAdminFeaturedNavItem('platform_ratings')}>
                  <FaStar className="mr-3" />
                  Service Ratings
                  <span className="ml-auto rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                    Trust
                  </span>
                </NavLink>

                <NavLink to="/super-admin?tab=recruitment" className={() => superAdminNavItem('recruitment')}>
                  <FaUserShield className="mr-3" />
                  Recruitment
                </NavLink>

                <NavLink to="/super-admin/seo" className={navItem}>
                  <FaGlobe className="mr-3" />
                  SEO Dashboard
                </NavLink>

                <NavLink to="/super-admin?tab=registration_access" className={() => superAdminNavItem('registration_access')}>
                  <FaMapMarkerAlt className="mr-3" />
                  Registration Access
                </NavLink>

                <NavLink to="/super-admin?tab=fraud" className={() => superAdminNavItem('fraud')}>
                  <FaShieldAlt className="mr-3" />
                  Fraud
                </NavLink>

                <NavLink to="/super-admin/transportation" className={() => superAdminNavItem('transportation')}>
                  <FaTruck className="mr-3" />
                  Transportation Oversight
                </NavLink>

                <NavLink to="/super-admin?tab=survey" className={() => superAdminNavItem('survey')}>
                  <FaChartLine className="mr-3" />
                  Survey &amp; Analysis
                </NavLink>

                <NavLink to="/super-admin?tab=diaspora" className={() => superAdminNavItem('diaspora')}>
                  <FaGlobe className="mr-3" />
                  Diaspora
                </NavLink>

                <NavLink to="/super-admin?tab=appeals" className={() => superAdminNavItem('appeals')}>
                  <FaExclamationTriangle className="mr-3" />
                  Appeals
                </NavLink>

                <NavLink to="/super-admin?tab=logs" className={() => superAdminNavItem('logs')}>
                  <FaLock className="mr-3" />
                  Logs
                </NavLink>

                <NavLink to="/super-admin/tour-analytics" className={navItem}>
                  <FaChartLine className="mr-3" />
                  {t('tour.analytics.nav_label', 'Tour Analytics')}
                </NavLink>

                <NavLink to="/super-admin/tour-music" className={navItem}>
                  <FaMusic className="mr-3" />
                  {t('tour.music.nav_label', 'Tour Music')}
                </NavLink>
              </div>
            </div>
          )}

          {isRecruitmentAdmin && (
            <div>
              
              <div className="space-y-1">
                <NavLink to="/admin/recruitment?tab=overview" className={() => recruitmentNavItem('overview')}>
                  <FaTachometerAlt className="mr-3" />
                  Overview
                </NavLink>
                <NavLink to="/admin/recruitment?tab=cycles" className={() => recruitmentNavItem('cycles')}>
                  <FaClipboardList className="mr-3" />
                  Cycles
                </NavLink>
                <NavLink to="/admin/recruitment?tab=roles" className={() => recruitmentNavItem('roles')}>
                  <FaUserShield className="mr-3" />
                  Roles
                </NavLink>
                <NavLink to="/admin/recruitment?tab=locations" className={() => recruitmentNavItem('locations')}>
                  <FaMapMarkerAlt className="mr-3" />
                  Locations
                </NavLink>
                <NavLink to="/admin/recruitment?tab=applicants" className={() => recruitmentNavItem('applicants')}>
                  <FaUsers className="mr-3" />
                  Applicants
                </NavLink>
                <NavLink to="/admin/recruitment?tab=interviews" className={() => recruitmentNavItem('interviews')}>
                  <FaCheckCircle className="mr-3" />
                  Interviews
                </NavLink>
              </div>
            </div>
          )}

          {/* STATE ADMIN */}
          {isStateAdmin && (
            <div>
              <div className="space-y-1">
                <NavLink to="/admin?tab=overview" className={() => stateOpsNavItem('overview')}>
                  <FaTachometerAlt className="mr-3" />
                  Overview
                </NavLink>

                <NavLink to="/admin?tab=property_requests" className={() => stateOpsNavItem('property_requests')}>
                  <FaHome className="mr-3" />
                  Properties
                </NavLink>

                <NavLink to="/admin?tab=users&user_type=tenant" className={() => navItemFor(location.pathname === '/admin' && stateOpsTab === 'users' && tenantViewActive)}>
                  <FaUserFriends className="mr-3 shrink-0" />
                  Tenants
                </NavLink>

                <NavLink to="/admin?tab=users" className={() => navItemFor(location.pathname === '/admin' && stateOpsTab === 'users' && !tenantViewActive)}>
                  <FaUsers className="mr-3" />
                  Users
                </NavLink>

                <NavLink to="/admin?tab=transactions" className={() => stateOpsNavItem('transactions')}>
                  <FaCreditCard className="mr-3 shrink-0" />
                  Transactions
                </NavLink>

                <NavLink to="/admin/transportation/state" className={navItem}>
                  <FaTruck className="mr-3 shrink-0" />
                  Transportation
                </NavLink>

                {messagesNavLink}

                <NavLink to="/admin?tab=oversight" className={() => stateOpsNavItem('oversight')}>
                  <FaChartBar className="mr-3 shrink-0" />
                  Reports
                </NavLink>

                {settingsNavLink}
              </div>
              <p className="px-4 pb-1 pt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">More tools</p>
              <div className="space-y-1">
                <NavLink to="/admin?tab=commissions" className={() => stateOpsNavItem('commissions')}>
                  <FaMoneyBill className="mr-3" />
                  Commissions
                </NavLink>

                <NavLink to="/admin?tab=withdrawals" className={() => stateOpsNavItem('withdrawals')}>
                  <FaMoneyBill className="mr-3" />
                  Commission Withdrawals
                </NavLink>
              </div>
            </div>
          )}

          {/* ZONAL ADMIN */}
          {isZonalAdmin && (
            <div>
              <div className="space-y-1">
                <NavLink to="/admin" end className={navItem}>
                  <FaTachometerAlt className="mr-3" />
                  Overview
                </NavLink>
                <NavLink to="/admin/properties" className={navItem}>
                  <FaHome className="mr-3" />
                  Properties
                </NavLink>
                <NavLink to="/admin/users?user_type=tenant" className={() => navItemFor(location.pathname === '/admin/users' && tenantViewActive)}>
                  <FaUserFriends className="mr-3 shrink-0" />
                  Tenants
                </NavLink>
                <NavLink to="/admin/users" className={() => navItemFor(location.pathname === '/admin/users' && !tenantViewActive)}>
                  <FaUsers className="mr-3" />
                  Users
                </NavLink>
                {/* No payments destination exists for zonal admin; omitted rather than mislabelled. */}
                <NavLink to="/admin/transportation/zonal" className={navItem}>
                  <FaTruck className="mr-3 shrink-0" />
                  Transportation
                </NavLink>
                {messagesNavLink}
                <NavLink to="/admin/applications" className={navItem}>
                  <FaChartBar className="mr-3 shrink-0" />
                  Reports
                </NavLink>
                {settingsNavLink}
              </div>
              <p className="px-4 pb-1 pt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">More tools</p>
              <div className="space-y-1">
                <NavLink to="/admin/verifications" className={navItem}>
                  <FaCheckCircle className="mr-3" />
                  Verifications
                </NavLink>
                <NavLink to="/admin/zonal-support-dashboard" className={navItem}>
                  <FaLifeRing className="mr-3" />
                  Zonal Support
                </NavLink>
              </div>
            </div>
          )}

          {/* ZONAL FINANCIAL ADMIN */}
          {isZonalFinancialAdmin && (
            <div>
                            <div className="space-y-1">
                <NavLink to="/admin/zonal-financial-dashboard#zonal-finance-personal" className={navItem}>
                  <FaWallet className="mr-3" />
                  Earnings Overview
                </NavLink>
                <NavLink to="/admin/zonal-financial-dashboard#zonal-finance-zone-overview" className={navItem}>
                  <FaChartLine className="mr-3" />
                  Zone Finance Overview
                </NavLink>
                <NavLink to="/admin/zonal-financial-dashboard#zonal-finance-withdrawals" className={navItem}>
                  <FaMoneyBill className="mr-3" />
                  Withdrawal History
                </NavLink>
                <NavLink to="/admin/zonal-financial-dashboard#zonal-finance-calculator-fees" className={navItem}>
                  <FaCalculator className="mr-3" />
                  Rent Calculator Fees
                </NavLink>
              </div>
            </div>
          )}

          {/* ZONAL SUPPORT ADMIN */}
          {isZonalSupportAdmin && (
            <div>
                            <div className="space-y-1">
                <NavLink to="/admin/zonal-support-dashboard?tab=overview" className={() => supportNavItem('overview')}>
                  <FaTachometerAlt className="mr-3" />
                  Customer Support
                </NavLink>
                <NavLink to="/admin/zonal-support-dashboard?tab=tickets" className={() => supportNavItem('tickets')}>
                  <FaLifeRing className="mr-3" />
                  Support Tickets
                </NavLink>
                <NavLink to="/admin/zonal-support-dashboard?tab=escalations" className={() => supportNavItem('escalations')}>
                  <FaArrowUp className="mr-3" />
                  Escalations
                </NavLink>
                <NavLink to="/admin/zonal-support-dashboard?tab=voice" className={() => supportNavItem('voice')}>
                  <FaPhone className="mr-3" />
                  Voice Desk
                </NavLink>
                <NavLink to="/admin/zonal-support-dashboard?tab=lawyers" className={() => supportNavItem('lawyers')}>
                  <FaUsers className="mr-3" />
                  Lawyer Directory
                </NavLink>
              </div>
            </div>
          )}

          {/* CORE */}
          {isCoreAdmin && (
          <div>
            <div className="space-y-1">
              <NavLink to="/admin" end className={navItem} data-tour-id="sidebar-dashboard">
                <FaTachometerAlt className="mr-3" />
                Overview
              </NavLink>

              <NavLink to="/admin/properties" className={navItem} data-tour-id="sidebar-properties">
                <FaHome className="mr-3" />
                Properties
              </NavLink>

              <NavLink to="/admin/users?user_type=tenant" className={() => navItemFor(location.pathname === '/admin/users' && tenantViewActive)} data-tour-id="sidebar-tenants">
                <FaUserFriends className="mr-3 shrink-0" />
                Tenants
              </NavLink>

              <NavLink to="/admin/users" className={() => navItemFor(location.pathname === '/admin/users' && !tenantViewActive)} data-tour-id="sidebar-users">
                <FaUsers className="mr-3" />
                Users
              </NavLink>

              <NavLink to="/admin/ledger" className={navItem} data-tour-id="sidebar-ledger-integrity">
                <FaCreditCard className="mr-3 shrink-0" />
                Ledger
                {!ledgerIntegrity && (
                  <span className="ml-auto bg-red-600 text-white text-xs px-2 py-0.5 rounded-full animate-pulse">
                    !
                  </span>
                )}
              </NavLink>

              <NavLink to="/admin/fumigation-cleaning" className={navItem} data-tour-id="sidebar-fumigation">
                <FaSprayCan className="mr-3 shrink-0" />
                Fumigation & Cleaning
              </NavLink>

              {messagesNavLink}

              {role === 'admin' ? (
                <NavLink to="/admin/tour-analytics" className={navItem} data-tour-id="sidebar-tour-analytics">
                  <FaChartBar className="mr-3 shrink-0" />
                  Reports
                </NavLink>
              ) : (
                <NavLink to="/admin/inspections" className={navItem} data-tour-id="sidebar-inspections">
                  <FaChartBar className="mr-3 shrink-0" />
                  Reports
                </NavLink>
              )}

              {settingsNavLink}
            </div>
            <p className="px-4 pb-1 pt-5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">More tools</p>
            <div className="space-y-1">
              <NavLink to="/admin/applications" className={navItem} data-tour-id="sidebar-applications">
                <FaFileAlt className="mr-3" />
                Applications
              </NavLink>

              <NavLink to="/admin?tab=property_requests" className={navItem} data-tour-id="sidebar-property-requests">
                <FaHome className="mr-3" />
                Property Requests
              </NavLink>

              <NavLink to="/admin/transportation" className={navItem} data-tour-id="sidebar-transportation">
                <FaTruck className="mr-3" />
                Transportation
              </NavLink>

              {role === 'admin' && (
                <NavLink to="/admin/inspections" className={navItem} data-tour-id="sidebar-inspections">
                  <FaClipboardList className="mr-3" />
                  Inspections
                </NavLink>
              )}

              {role === 'admin' && (
              <NavLink to="/admin/agents" className={navItem} data-tour-id="sidebar-agent-management">
                <FaUserShield className="mr-3" />
                Agent Management
              </NavLink>
              )}
            </div>
          </div>
          )}

                    {/* FUMIGATION ADMIN */}
          {isFumigationAdmin && role !== 'super_fumigation_admin' && (
            <div>
                            <div className="space-y-1">
                <NavLink to={fumigationBasePath} className={navItem}>
                  <FaSprayCan className="mr-3" />
                  Overview
                </NavLink>
                <NavLink to={`${fumigationBasePath}#fumigation-bookings`} className={navItem}>
                  <FaClipboardList className="mr-3" />
                  Booking Queue
                </NavLink>
                <NavLink to={`${fumigationBasePath}#support-escalations`} className={navItem}>
                  <FaArrowUp className="mr-3" />
                  Support Escalations
                </NavLink>
                <NavLink to={`${fumigationBasePath}#fumigation-filters`} className={navItem}>
                  <FaFilter className="mr-3" />
                  Filters & Exports
                </NavLink>
              </div>
            </div>
          )}

          {/* SUPER FUMIGATION ADMIN */}
          {role === 'super_fumigation_admin' && (
            <div>
                            <div className="space-y-1">
                <NavLink to={`${fumigationBasePath}?tab=overview`} className={() => fumigationNavItem('overview')}>
                  <FaSprayCan className="mr-3" />
                  Overview
                </NavLink>
                <NavLink to={`${fumigationBasePath}?tab=operations`} className={() => fumigationNavItem('operations')}>
                  <FaClipboardList className="mr-3" />
                  Operations
                </NavLink>
                <NavLink to={`${fumigationBasePath}?tab=escalations`} className={() => fumigationNavItem('escalations')}>
                  <FaArrowUp className="mr-3" />
                  Escalations
                </NavLink>
              </div>
            </div>
          )}

          {/* TRANSPORTATION ADMIN */}
          {isTransportationAdmin && (
            <div>
                            {role === 'super_transportation_admin' ? (
                <div className="space-y-1">
                  <NavLink to={`${transportationBasePath}?tab=overview`} className={() => transportationNavItem('overview')}>
                    <FaTachometerAlt className="mr-3" />
                    Overview
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=tracking`} className={() => transportationNavItem('tracking')}>
                    <FaBroadcastTower className="mr-3" />
                    National Fleet Tracking
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=state-admins`} className={() => transportationNavItem('state-admins')}>
                    <FaUsers className="mr-3" />
                    State Admins
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=alerts`} className={() => transportationNavItem('alerts')}>
                    <FaExclamationTriangle className="mr-3" />
                    Alerts
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=support-escalations`} className={() => transportationNavItem('support-escalations')}>
                    <FaArrowUp className="mr-3" />
                    Escalations
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=health`} className={() => transportationNavItem('health')}>
                    <FaShieldAlt className="mr-3" />
                    System Health
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=metrics`} className={() => transportationNavItem('metrics')}>
                    <FaChartLine className="mr-3" />
                    Metrics
                  </NavLink>
                </div>
              ) : role === 'zonal_transportation_admin' ? (
                <div className="space-y-1">
                  <NavLink to={`${transportationBasePath}?tab=overview`} className={() => transportationNavItem('overview')}>
                    <FaTachometerAlt className="mr-3" />
                    Zonal Overview
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=tracking`} className={() => transportationNavItem('tracking')}>
                    <FaBroadcastTower className="mr-3" />
                    Live Zonal Fleet Radar
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=states`} className={() => transportationNavItem('states')}>
                    <FaMapMarkerAlt className="mr-3" />
                    Member States Activity
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=bookings`} className={() => transportationNavItem('bookings')}>
                    <FaClipboardList className="mr-3" />
                    Zonal Bookings
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=incidents`} className={() => transportationNavItem('incidents')}>
                    <FaExclamationTriangle className="mr-3" />
                    Zonal Incidents
                  </NavLink>
                </div>
              ) : (
                <div className="space-y-1">
                  <NavLink to={`${transportationBasePath}?tab=overview`} className={() => transportationNavItem('overview')}>
                    <FaTachometerAlt className="mr-3" />
                    Overview
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=tracking`} className={() => transportationNavItem('tracking')}>
                    <FaBroadcastTower className="mr-3" />
                    Live Fleet Tracking
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=bookings`} className={() => transportationNavItem('bookings')}>
                    <FaClipboardList className="mr-3" />
                    Bookings
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=services`} className={() => transportationNavItem('services')}>
                    <FaTruck className="mr-3" />
                    Services
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=alerts`} className={() => transportationNavItem('alerts')}>
                    <FaExclamationTriangle className="mr-3" />
                    Alerts
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=support-escalations`} className={() => transportationNavItem('support-escalations')}>
                    <FaArrowUp className="mr-3" />
                    Support Escalations
                  </NavLink>
                  <NavLink to={`${transportationBasePath}?tab=analytics`} className={() => transportationNavItem('analytics')}>
                    <FaChartLine className="mr-3" />
                    Analytics
                  </NavLink>
                </div>
              )}
            </div>
          )}


          {/* LEGAL */}
          {isCoreAdmin && (
          <div>

            
            <div className="space-y-1">

              <NavLink to="/admin/verifications" className={navItem} data-tour-id="sidebar-verification">
                <FaCheckCircle className="mr-3" />
                Identity Verification
                {badgePill(liveBadges.pendingVerifications, 'amber')}
              </NavLink>

              <NavLink to="/admin/lawyer-invites" className={navItem} data-tour-id="sidebar-lawyer-invites">
                <FaEnvelope className="mr-3" />
                Lawyer Invites
              </NavLink>

              <NavLink to="/admin/evidence-verifications" className={navItem} data-tour-id="sidebar-evidence">
                <FaShieldAlt className="mr-3" />
                Evidence Verification
              </NavLink>

              {role === 'admin' && (
              <NavLink to="/admin/compliance" className={navItem} data-tour-id="sidebar-compliance">
                <FaShieldAlt className="mr-3" />
                Compliance & Risk

                {riskScore > 12 && (
                  <span className="ml-auto bg-red-500 text-white text-xs px-2 py-0.5 rounded-full">
                    High
                  </span>
                )}
              </NavLink>
              )}

            </div>

          </div>
          )}


                    {/* FINANCIAL ADMIN NAV */}
          {isFinancialAdmin && (
            <div>
              
              <div className="space-y-1">
                <NavLink to="/admin/financial-dashboard?tab=overview" className={() => financialNavItem('overview')}>
                  <FaMoneyBill className="mr-3" />
                  Overview
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=transactions" className={() => financialNavItem('transactions')}>
                  <FaFileAlt className="mr-3" />
                  Transactions
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=state-admins" className={() => financialNavItem('state-admins')}>
                  <FaUsers className="mr-3" />
                  State Admins
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=frozen-funds" className={() => financialNavItem('frozen-funds')}>
                  <FaLock className="mr-3" />
                  Frozen Funds
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=withdrawals" className={() => financialNavItem('withdrawals')}>
                  <FaMoneyBill className="mr-3" />
                  Withdrawals
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=support-escalations" className={() => financialNavItem('support-escalations')}>
                  <FaArrowUp className="mr-3" />
                  Support Escalations
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=audit-trail" className={() => financialNavItem('audit-trail')}>
                  <FaShieldAlt className="mr-3" />
                  Audit Trail
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=calculator-fees" className={() => financialNavItem('calculator-fees')}>
                  <FaCalculator className="mr-3" />
                  Calculator Fees
                </NavLink>
              </div>
            </div>
          )}

          {/* LGA SUPPORT */}
          {isLgaSupportAdmin && (
            <div>
              
              <div className="space-y-1">
                <NavLink to="/admin/lga-support-dashboard?tab=overview" className={() => supportNavItem('overview')}>
                  <FaTachometerAlt className="mr-3" />
                  Customer Support
                </NavLink>

                <NavLink to="/admin/lga-support-dashboard?tab=property_requests" className={() => supportNavItem('property_requests')}>
                  <FaHome className="mr-3" />
                  Property Requests
                </NavLink>

                <NavLink to="/admin/lga-support-dashboard?tab=tenancy" className={() => supportNavItem('tenancy')}>
                  <FaClipboardList className="mr-3" />
                  Tenancy Actions
                </NavLink>

                <NavLink to="/admin/lga-support-dashboard?tab=tickets" className={() => supportNavItem('tickets')}>
                  <FaLifeRing className="mr-3" />
                  Support Tickets
                  {badgePill(liveBadges.pendingSupportQueue)}
                </NavLink>

                <NavLink to="/admin/lga-support-dashboard?tab=escalations" className={() => supportNavItem('escalations')}>
                  <FaArrowUp className="mr-3" />
                  Escalations
                </NavLink>

                <NavLink to="/admin/lga-support-dashboard?tab=voice" className={() => supportNavItem('voice')}>
                  <FaPhone className="mr-3" />
                  Voice Desk
                </NavLink>

                <NavLink to="/admin/lga-support-dashboard?tab=lawyers" className={() => supportNavItem('lawyers')}>
                  <FaUserShield className="mr-3" />
                  Lawyer Directory
                </NavLink>
              </div>
            </div>
          )}

          {/* LGA FINANCIAL ADMIN NAV */}
          {isLgaFinancialAdmin && (
            <div>
              
              <div className="space-y-1">
                <NavLink to="/admin/financial-dashboard?tab=overview#lga-finance-overview" className={() => financialNavItem('overview')}>
                  <FaMoneyBill className="mr-3" />
                  Overview
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=withdrawals#lga-finance-withdrawals" className={() => financialNavItem('withdrawals')}>
                  <FaWallet className="mr-3" />
                  Withdrawal History
                </NavLink>

                <NavLink to="/admin/financial-dashboard?tab=calculator-fees#lga-finance-calculator-fees" className={() => financialNavItem('calculator-fees')}>
                  <FaCalculator className="mr-3" />
                  Calculator Fees
                </NavLink>

              </div>
            </div>
          )}

          {/* SUPER FINANCIAL ADMIN NAV */}
          {isSuperFinancialAdmin && (
            <div>
              
              <div className="space-y-1">
                <NavLink to="/admin/super-financial-dashboard?panel=overview" className={() => superFinancialNavItem('overview')}>
                  <FaMoneyBill className="mr-3" />
                  Overview
                </NavLink>

                <NavLink to="/admin/super-financial-dashboard?panel=transactions" className={() => superFinancialNavItem('transactions')}>
                  <FaFileAlt className="mr-3" />
                  Transactions
                </NavLink>

                <NavLink to="/admin/super-financial-dashboard?panel=state-performance" className={() => superFinancialNavItem('state-performance')}>
                  <FaUsers className="mr-3" />
                  State Performance
                </NavLink>

                <NavLink to="/admin/super-financial-dashboard?panel=withdrawals" className={() => superFinancialNavItem('withdrawals')}>
                  <FaMoneyBill className="mr-3" />
                  Personal Withdrawals
                </NavLink>

                <NavLink to="/admin/super-financial-dashboard?panel=frozen-funds" className={() => superFinancialNavItem('frozen-funds')}>
                  <FaLock className="mr-3" />
                  Frozen Funds
                </NavLink>

                <NavLink to="/admin/super-financial-dashboard?panel=support-escalations" className={() => superFinancialNavItem('support-escalations')}>
                  <FaArrowUp className="mr-3" />
                  Support Escalations
                </NavLink>

                <NavLink to="/admin/super-financial-dashboard?panel=overview#super-financial-calculator-fees" className={() => superFinancialNavItem('overview')}>
                  <FaCalculator className="mr-3" />
                  Calculator Fees
                </NavLink>
              </div>
            </div>
          )}

          {/* STATE FINANCIAL & SUPPORT NAV */}
          {(isStateFinancialAdmin || isStateSupportAdmin) && (
            <div>
              
              <div className="space-y-1">
                {isStateFinancialAdmin && (
                  <NavLink to="/admin" className={navItem}>
                    <FaMapMarkerAlt className="mr-3" />
                    State Dashboard
                  </NavLink>
                )}

                  {isStateFinancialAdmin && (
                   <NavLink to="/admin?tab=calculator-fees" className={navItem}>
                      <FaCalculator className="mr-3" />
                      Calculator Fees
                   </NavLink>
                  )}

                  {isStateFinancialAdmin && (
                   <NavLink to="/admin/withdrawals" className={navItem}>
                      <FaMoneyBill className="mr-3" />
                      Commission Withdrawals
                      {badgePill(liveBadges.pendingWithdrawals, 'blue')}
                   </NavLink>
                  )}

                  {(isStateAdmin || isStateFinancialAdmin) && (
                   <NavLink to="/admin?tab=property_requests" className={navItem}>
                      <FaHome className="mr-3" />
                      Property Requests
                   </NavLink>
                  )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=overview" className={() => supportNavItem('overview')}>
                    <FaTachometerAlt className="mr-3" />
                    Customer Support
                    {badgePill(liveBadges.pendingSupportQueue)}
                  </NavLink>
                )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=queue" className={() => supportNavItem('queue')}>
                    <FaMapMarkerAlt className="mr-3" />
                    Migration Queue
                  </NavLink>
                )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=property_requests" className={() => supportNavItem('property_requests')}>
                    <FaHome className="mr-3" />
                    Property Requests
                  </NavLink>
                )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=tenancy" className={() => supportNavItem('tenancy')}>
                    <FaClipboardList className="mr-3" />
                    Tenancy Actions
                  </NavLink>
                )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=tickets" className={() => supportNavItem('tickets')}>
                    <FaLifeRing className="mr-3" />
                    Support Tickets
                    {badgePill(liveBadges.pendingSupportQueue)}
                  </NavLink>
                )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=escalations" className={() => supportNavItem('escalations')}>
                    <FaArrowUp className="mr-3" />
                    Escalations
                  </NavLink>
                )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=voice" className={() => supportNavItem('voice')}>
                    <FaPhone className="mr-3" />
                    Voice Desk
                  </NavLink>
                )}

                  {isStateSupportAdmin && (
                   <NavLink to="/admin/state-support-dashboard?tab=lawyers" className={() => supportNavItem('lawyers')}>
                    <FaUserShield className="mr-3" />
                    Lawyer Directory
                  </NavLink>
                )}

                {(isStateFinancialAdmin || isStateSupportAdmin) && (
                  <NavLink to="/admin/transportation/state" className={navItem}>
                    <FaTruck className="mr-3" />
                    Transportation Monitor
                  </NavLink>
                )}

              </div>
            </div>
          )}

          {!isSuperAdmin && !isCoreAdmin && !isStateAdmin && !isZonalAdmin && messagesNavLink}
          {!isSuperAdmin && !isCoreAdmin && !isStateAdmin && !isZonalAdmin && settingsNavLink}
          {!isSuperAdmin && <NavLink to={`${shellBase}/code-of-conduct`} className={navItem}><FaFileAlt className="mr-3" />{role === "recruitment_admin" || user?.is_recruitment_admin ? "Conduct documents and reviews" : "My Code of Conduct"}</NavLink>}
          {['super_support_admin', 'state_support_admin', 'lga_support_admin', 'zonal_support_admin'].includes(role) && (
            <NavLink to={`${shellBase}/whatsapp-support`} className={navItem}><FaWhatsapp className="mr-3" />WhatsApp support inbox</NavLink>
          )}
          {['super_support_admin', 'state_support_admin', 'lga_support_admin'].includes(role) && <>
            <NavLink to={`${shellBase}/support-languages`} className={navItem}><FaHeadset className="mr-3" />Support languages and availability</NavLink>
          </>}
        </nav>


        {!isSuperAdmin && (
        <div className="mx-3 mb-2 shrink-0 rounded-2xl border border-blue-100 bg-gradient-to-b from-blue-50 to-white px-4 py-2.5 text-center">
          <span className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-white text-base text-[#0a2a5e] shadow-sm ring-1 ring-blue-100">
            <FaLifeRing aria-hidden="true" />
          </span>
          <p className="mt-1.5 text-sm font-bold text-[#0a2a5e]">Need help?</p>
          <p className="mt-0.5 text-xs text-slate-500">{isNationalScope ? 'National Coverage' : 'Coverage'} · {coverageSubtitle}</p>
          <p className="mt-1.5 flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-600">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
            Systems Operational
          </p>
          <Link
            to={`${shellBase}/support`}
            className="mt-2 inline-flex min-h-10 items-center justify-center rounded-full bg-[#0a2a5e] px-5 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-[#123a7a]"
          >
            Get support
          </Link>
        </div>
        )}
        <div className="shrink-0 border-t border-slate-100 p-2.5">
          <div className="mb-1.5 flex items-center gap-3 px-1">
            <UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-sm shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" />
            <span className="min-w-0"><span className="block truncate text-sm font-bold text-slate-900">{displayName}</span><span className="block truncate text-xs text-slate-500">{user?.email || roleLabel}</span></span>
          </div>

          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center px-4 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg"
            data-tour-id="sidebar-logout"
          >
            <FaSignOutAlt className="mr-2" />
            Logout
          </button>

        </div>

      </aside>


      {/* MAIN CONTENT */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="staff-toolbar sticky top-0 z-30 hidden items-center gap-1 border-b border-gray-200 bg-white/95 px-6 py-2.5 shadow-sm backdrop-blur lg:flex ">
          {renderGlobalSearch()}

          <div className="flex items-center gap-1">
            {isTransportDashboard(location.pathname) && <TransportHeaderActions />}
            <HeadphoneSupportButton />
            {!isTransportDashboard(location.pathname) && (
            <div className="relative shrink-0" ref={notifRef}>
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                data-tour-id="header-notifications"
                className="relative p-2.5 text-gray-600 hover:text-[#0a2a5e] hover:bg-blue-50 rounded-xl transition-all duration-200"
                aria-label={t('header.notifications')}
              >
                <FaBell className="text-lg" />
                {notifUnreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {notifUnreadCount > 99 ? '99+' : notifUnreadCount}
                  </span>
                )}
              </button>
            </div>
            )}
          </div>

          <div
            className="hidden shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 shadow-sm 2xl:flex"
            aria-label={`Current scope: ${scopeLabel}`}
            title={`Current scope: ${scopeLabel}`}
          >
            <FaGlobe aria-hidden="true" className="text-[#0a2a5e]" />
            <span className="max-w-[140px] truncate">{scopeLabel}</span>
            <FaChevronDown aria-hidden="true" className="text-[10px] text-slate-400" />
          </div>

          <div className="relative shrink-0" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => setProfileMenuOpen((open) => !open)}
              data-tour-id="header-user-menu"
              className="flex items-center gap-2.5 rounded-full border border-gray-200 bg-white py-1.5 pl-1.5 pr-3 text-left shadow-sm transition hover:bg-gray-50"
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
            >
              <UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-xs shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" />
              <span className="hidden min-w-0 2xl:block">
                <span className="block max-w-[160px] truncate text-sm font-semibold text-gray-900">
                  {displayName}
                </span>
                <span className="block max-w-[160px] truncate text-xs text-gray-500">
                  {roleLabel}
                </span>
              </span>
              <FaChevronDown
                className={`text-xs text-gray-500 transition-transform ${
                  profileMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {profileMenuOpen && (
              <div
                className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-gray-100 bg-white py-2 shadow-xl"
                role="menu"
              >
                <div className="border-b border-gray-100 px-4 py-3">
                  <p className="truncate text-sm font-semibold text-gray-900">
                    {displayName}
                  </p>
                  <p className="truncate text-xs text-gray-500">{user?.email}</p>
                  <RoleBadge role={role} className="mt-2" />
                </div>

                <NavLink
                  to={`${shellBase}/profile`}
                  className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition hover:bg-gray-50 hover:text-gray-900"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    scrollDashboardToTarget('', mainContentRef.current);
                  }}
                  role="menuitem"
                >
                  <FaUserCircle className="text-xs text-gray-500" />
                  Profile
                </NavLink>

                {!isSuperAdmin && <NavLink
                  to={`${shellBase}/my-staff-identity`}
                  className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#0a2a5e] transition hover:bg-blue-50"
                  onClick={() => {
                    setProfileMenuOpen(false);
                  }}
                  role="menuitem"
                >
                  <FaIdCard className="text-xs text-[#0a2a5e]" />
                  My Staff Identity
                </NavLink>}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2 border-t border-gray-100 px-4 py-2.5 text-left text-sm text-red-600 transition hover:bg-red-50"
                  role="menuitem"
                >
                  <FaSignOutAlt className="text-xs" />
                  Logout
                </button>
              </div>
            )}
          </div>
        </header>

        <header className="staff-toolbar sticky top-0 z-30 flex items-center gap-1 border-b border-gray-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur lg:hidden">
          <button
            type="button"
            aria-label="Open admin menu"
            aria-expanded={mobileSidebarOpen}
            aria-controls="admin-workspace-menu"
            className="rounded-lg border border-gray-200 bg-white p-2 text-gray-700 shadow-sm hover:bg-gray-50"
            onClick={() => setMobileSidebarOpen(true)}
          >
            <FaBars />
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className="truncate text-sm font-semibold text-gray-900">{roleTheme.panelTitle}</p>
            <p className="truncate text-xs text-gray-500">
              {assignedLgaLabel || (scopeLabel !== 'Nigeria' ? scopeLabel : displayName)}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {isTransportDashboard(location.pathname) && <TransportHeaderActions />}
            <HeadphoneSupportButton compact />
            {!isTransportDashboard(location.pathname) && (
            <div className="relative" ref={notifRefMobile}>
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                data-tour-id="header-notifications"
                className="relative p-2 text-gray-600 hover:text-[#0a2a5e] hover:bg-blue-50 rounded-xl transition-all duration-200"
                aria-label={t('header.notifications')}
              >
                <FaBell className="text-base" />
                {notifUnreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-red-500 px-0.5 text-[9px] font-bold text-white ring-2 ring-white">
                    {notifUnreadCount > 99 ? '99+' : notifUnreadCount}
                  </span>
                )}
              </button>
            </div>
            )}
          </div>
          <Link
            to={`${shellBase}/profile`}
            aria-label={`Profile: ${displayName}`}
            className="shrink-0 rounded-full"
          >
            <UserAvatar aria-hidden="true" photo={user?.profile_picture_url || user?.passport_photo_url || user?.avatar_url || user?.profile_image_url || user?.photo_url || user?.official_photo_url} name={displayName} className="h-9 w-9 text-xs shrink-0 rounded-full object-cover font-bold bg-[#0a2a5e]" />
          </Link>
        </header>
        <div className="border-b border-gray-200 bg-white/95 px-4 py-2 lg:hidden">
          {renderGlobalSearch(true)}
        </div>

        {showNotifications && (
          <div
            ref={notifDropdownRef}
            className="fixed left-2 right-2 top-20 z-50 flex max-h-[70vh] w-auto max-w-[calc(100vw-16px)] origin-top-right flex-col rounded-2xl border border-gray-100 bg-white py-2 shadow-elevated-lg lg:left-auto lg:right-4 lg:top-16 lg:w-96"
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2">
              <h3 className="text-sm font-semibold text-gray-900">{t('header.notifications')}</h3>
              {notifUnreadCount > 0 && (
                <button onClick={markAllNotifsAsRead} className="text-xs font-medium text-[#0a2a5e] hover:text-[#123a7a]">
                  {t('header.mark_all_read')}
                </button>
              )}
            </div>
            <NotificationSearchField value={notificationQuery} onChange={setNotificationQuery} />
            <div className="flex-1 min-w-0 overflow-y-auto">
              {visibleNotifications.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <FaBell className="mx-auto mb-2 text-2xl text-gray-300" />
                  <p className="text-sm text-gray-500">{isSearching ? t('header.no_matching_notifications', 'No matching notifications') : t('header.no_notifications')}</p>
                </div>
              ) : (
                <NotificationDayGroups notifications={visibleNotifications}>
                  {notif => (
                      <div
                        key={notif.id}
                        className={`cursor-pointer border-b border-gray-50 px-4 py-3 transition-colors hover:bg-gray-50 ${!notif.is_read ? 'bg-blue-50/60' : ''}`}
                        onClick={() => {
                          setSelectedNotification(notif);
                          if (!notif.is_read) markNotifAsRead(notif.id);
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-gray-900">{notif.title}</p>
                            <p className="mt-0.5 truncate text-xs text-gray-600">{notif.message}</p>
                            <p className="mt-1 text-[10px] text-gray-400">
                              {new Date(notif.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </div>
                          {!notif.is_read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[#0a2a5e]" />}
                        </div>
                        {notif.link && (
                          <div className="mt-2 flex justify-end">
                            {(() => {
                              const action = getNotificationAction(notif.link);
                              const ActionIcon = action.icon;
                              return (
                                <Link
                                  to={notif.link}
                                  onClick={(e) => { e.stopPropagation(); setShowNotifications(false); }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#0a2a5e] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#123a7a]"
                                >
                                  <ActionIcon className="text-[10px]" />
                                  {t(`header.${action.labelKey}`, 'Take Action')}
                                </Link>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                  )}
                </NotificationDayGroups>
              )}
            </div>
          </div>
        )}

        {selectedNotification && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 backdrop-blur-sm"
            onClick={() => setSelectedNotification(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl border border-gray-100 bg-white shadow-elevated-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
                <h3 className="min-w-0 pr-3 text-base font-semibold text-gray-900">{selectedNotification.title}</h3>
                <button onClick={() => setSelectedNotification(null)} className="text-xl leading-none text-gray-400 hover:text-gray-600" aria-label="Close">&times;</button>
              </div>
              <div className="px-6 py-4">
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{selectedNotification.message}</p>
                <p className="mt-4 text-xs text-gray-400">
                  {new Date(selectedNotification.created_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              {selectedNotification.link && (
                <div className="flex justify-center border-t border-gray-100 px-6 py-4">
                  {(() => {
                    const action = getNotificationAction(selectedNotification.link);
                    const ActionIcon = action.icon;
                    return (
                      <Link
                        to={selectedNotification.link}
                        onClick={() => { setSelectedNotification(null); setShowNotifications(false); }}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#0a2a5e] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#123a7a]"
                      >
                        <ActionIcon className="text-xs" />
                        {t(`header.${action.labelKey}`, 'Take Action')}
                      </Link>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        )}

        <main ref={mainContentRef} className="staff-content min-w-0 flex-1 p-4 sm:p-5 lg:overflow-y-auto">
          {!isOverviewPage && (
            <div className="mb-3 border-b border-slate-200/70 pb-2">
              <BackToSuperAdminOverview to={overviewPath} currentLabel={breadcrumbLabel} />
            </div>
          )}
          {isSuperAdmin && location.pathname.startsWith('/super-admin/') && (
            <div className="mb-6">
              <CommissionWithdrawalBanner />
            </div>
          )}
          {isStateScopedAdmin && (
            <div className="staff-scope mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              You are viewing scoped admin data for <span className="font-semibold">{assignedStateLabel}{assignedLgaLabel ? `, ${assignedLgaLabel}` : ''}</span>.
            </div>
          )}
          {isZonalScopedAdmin && (
            <div className="staff-scope mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              You are viewing scoped zonal admin data for <span className="font-semibold">{assignedZoneLabel}</span>.
            </div>
          )}
          <Outlet />
        </main>
      </div>

    </div>
  );
};

export default function AdminLayout() {
  const { user } = useAuth();
  return user?.user_type === 'super_admin' ? <AdminDashboardGate endpoint="/auth/2fa/check">{() => <AdminLayoutContent />}</AdminDashboardGate> : <AdminLayoutContent />;
}

