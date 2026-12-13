import { NotificationDayGroups, NotificationSearchField, useNotificationSearch } from './NotificationSearch';
import { entryFor } from '../../propertyProtection/workflow.cjs';
import AssistedRegistrationCard from '../admin/AssistedRegistrationCard';
import UserAvatar from './UserAvatar';
import React, { useContext, useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { SocketContext } from '../../context/SocketContext';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { getDashboardPathForUser } from '../../utils/roleDashboard';
import HeadphoneSupportButton from '../calls/HeadphoneSupportButton';
import { FaBell, FaUser, FaSignOutAlt, FaEnvelope, FaBars, FaTimes, FaChevronDown, FaIdCard, FaTachometerAlt, FaFileAlt, FaCheckCircle, FaHeadset, FaExclamationTriangle, FaHome, FaTruck, FaLocationArrow, FaSprayCan, FaCompass } from 'react-icons/fa';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { isImpersonatingSession } from '../../services/authStorage';
import { playNotificationSound } from '../../utils/notificationSound';
import { useSpokenNotifications } from '../../hooks/useSpokenNotifications';

const scrollToLinkedRoute = (to) => {
  if (typeof window === 'undefined') return;

  window.setTimeout(() => {
    const hash = typeof to === 'string' && to.includes('#')
      ? to.slice(to.indexOf('#') + 1)
      : '';

    if (hash) {
      const target = document.getElementById(decodeURIComponent(hash));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }

    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  }, 0);
};

const getInternalNotificationPath = (link) => {
  if (typeof window === 'undefined') return null;
  const raw = String(link || '').trim();
  if (!raw) return null;

  try {
    const url = new URL(raw, window.location.origin);
    const isRentalHubHost = ['rentalhub.com.ng', 'www.rentalhub.com.ng'].includes(
      url.hostname.toLowerCase()
    );
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (url.origin !== window.location.origin && !isRentalHubHost) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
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

const Header = () => {
  const { user, isAuthenticated, logout, establishSession } = useAuth();
  const { socket } = useContext(SocketContext) || {};
  const navigate = useNavigate();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const avatarLongPressTimerRef = useRef(null);
  const avatarLongPressTriggeredRef = useRef(false);
  const [badgeCounts, setBadgeCounts] = useState({
    pendingVerifications: 0,
    pendingAdminApprovals: 0,
    pendingSupportQueue: 0,
    pendingWithdrawals: 0,
  });
    const [showNotifications, setShowNotifications] = useState(false);
    const [notifications, setNotifications] = useState([]);
  const { query: notificationQuery, setQuery: setNotificationQuery, visibleNotifications, isSearching } = useNotificationSearch(notifications, showNotifications);
    const [notifUnreadCount, setNotifUnreadCount] = useState(0);
    const [unreadTotal, setUnreadTotal] = useState(0);
    const [unreadMessages, setUnreadMessages] = useState(0);
    const unreadRequest = useRef(0);
    const accountRef = useRef(null);
    accountRef.current = isAuthenticated ? user?.id : null;
    const [selectedNotification, setSelectedNotification] = useState(null);
    const [spokenEnabled, setSpokenEnabled] = useState(false);
    const { unavailableLanguage } = useSpokenNotifications({ enabled: spokenEnabled && !!user?.id, userId: user?.id });
    const [showAvatarPopup, setShowAvatarPopup] = useState(false);
    const notifRef = useRef(null);
    const prevUnreadRef = useRef(0);
  const { t } = useTranslation();
  const isImpersonating = isImpersonatingSession();
  const role = String(user?.user_type || '').toLowerCase();

  const roleDashboardPath = useMemo(
    () => getDashboardPathForUser(user, '/dashboard'),
    [user]
  );

 // Track scroll for glass effect
  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setShowUserMenu(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return undefined;

    let isCancelled = false;

    const fetchBadgeCounts = async () => {
      const next = {
        pendingVerifications: 0,
        pendingAdminApprovals: 0,
        pendingSupportQueue: 0,
        pendingWithdrawals: 0,
      };

      if (role === 'admin' || role === 'lga_admin') {
        try {
          const adminStatsRes = await api.get('/admin/stats');
          next.pendingVerifications = Number(adminStatsRes.data?.data?.pendingVerifications || 0);
        } catch {
          // Ignore badge fetch errors.
        }
      }

      if (role === 'super_admin') {
        try {
          const pendingAdminsRes = await api.get('/super/pending-admins');
          next.pendingAdminApprovals = Array.isArray(pendingAdminsRes.data?.data)
            ? pendingAdminsRes.data.data.length
            : 0;
        } catch {
          // Ignore badge fetch errors.
        }
      }

      if (role === 'state_support_admin') {
        try {
          const supportQueueRes = await api.get('/state-migrations/support/queue?stage=incoming&status=pending');
          next.pendingSupportQueue = Array.isArray(supportQueueRes.data?.data)
            ? supportQueueRes.data.data.length
            : 0;
        } catch {
          // Ignore badge fetch errors.
        }
      }

      if (role === 'state_admin' || role === 'state_financial_admin') {
        try {
          const withdrawalsRes = await api.get('/state-admin/withdrawals');
          const rows = withdrawalsRes.data?.data?.withdrawals || [];
          next.pendingWithdrawals = rows.filter((row) => String(row.status || '').toLowerCase() === 'pending').length;
        } catch {
          // Ignore badge fetch errors.
        }
      }

      if (!isCancelled) {
        setBadgeCounts(next);
      }
    };

    fetchBadgeCounts();
    const intervalId = setInterval(fetchBadgeCounts, 30000);

    return () => {
      isCancelled = true;
      clearInterval(intervalId);
    };
  }, [isAuthenticated, role, user?.id]);

      // Fetch user notifications (reminders from admin)
  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated || !user?.id) return;
    const request = ++unreadRequest.current;
    const current = () => request === unreadRequest.current && accountRef.current === user.id;
    // One database snapshot drives the bell, envelope and logo counts.
    try {
      const activityRes = await api.get('/notifications/unread/activity');
      const data = activityRes.data?.data;
      if (current() && activityRes.data?.success && data &&
          Number.isFinite(Number(data.total)) && Number.isFinite(Number(data.unread_messages))) {
        setUnreadTotal(Number(data.total));
        setUnreadMessages(Number(data.unread_messages));
        setNotifUnreadCount(Number(data.unread_notifications || 0));
      }
    } catch { /* Preserve the last confirmed count when the network fails. */ }
    try {
      const res = await api.get('/notifications', { params: { limit: 10 } });
      if (current() && res.data?.success) {
        setNotifications(res.data.data || []);
      }
    } catch {
      // Ignore errors
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    setUnreadTotal(0); setUnreadMessages(0); setNotifUnreadCount(0); setNotifications([]);
    fetchNotifications();
    return () => { unreadRequest.current++; };
  }, [fetchNotifications]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return undefined;
    let active = true;
    let timer;
    let generation = 0;
    const schedule = () => {
      clearTimeout(timer);
      const attempt = ++generation;
      const delay = (socket?.connected ? 120000 : 30000) + Math.floor(Math.random() * 5000);
      timer = setTimeout(async () => {
        if (!active || attempt !== generation) return;
        if (document.visibilityState !== 'hidden') await fetchNotifications();
        if (active && attempt === generation) schedule();
      }, delay);
    };
    schedule();
    socket?.on('disconnect', schedule);
    return () => {
      active = false;
      clearTimeout(timer);
      socket?.off('disconnect', schedule);
    };
  }, [socket, isAuthenticated, user?.id, fetchNotifications]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return undefined;
    let timer;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(fetchNotifications, 150); };
    const events = ['connect', 'message:new', 'message:read', 'message:deleted', 'notification:new', 'unread:changed'];
    events.forEach(event => socket?.on(event, refresh));
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      events.forEach(event => socket?.off(event, refresh));
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [socket, isAuthenticated, user?.id, fetchNotifications]);

  useEffect(() => {
    if (notifUnreadCount > prevUnreadRef.current) {
      playNotificationSound();
    }
    prevUnreadRef.current = notifUnreadCount;
  }, [notifUnreadCount]);

  const fetchSpokenPreference = useCallback(async () => {
    if (!isAuthenticated || !user?.id) return;
    try {
      const res = await api.get('/notifications/preferences');
      if (res.data?.success) setSpokenEnabled(!!res.data.data?.spokenNotificationsEnabled);
    } catch {
      // Ignore - visual notifications remain source of truth
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => { fetchSpokenPreference(); }, [fetchSpokenPreference]);

  const toggleSpokenNotifications = async () => {
    const next = !spokenEnabled;
    setSpokenEnabled(next);
    try {
      await api.patch('/notifications/preferences', { preferences: { spokenNotificationsEnabled: next } });
    } catch {
      setSpokenEnabled(!next);
      toast.error('Failed to update spoken notification setting');
    }
  };

  const markNotifAsRead = async (notifId) => {
    try {
      await api.patch(`/notifications/${notifId}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n))
      );
      setNotifUnreadCount((prev) => Math.max(0, prev - 1));
      setUnreadTotal((prev) => Math.max(0, prev - 1));
      void fetchNotifications();
    } catch {
      // Ignore
    }
  };

  const openNotification = (notif) => {
    if (!notif.is_read) void markNotifAsRead(notif.id);
    if (!notif.link) {
      setSelectedNotification(notif);
      return;
    }

    const destination = getInternalNotificationPath(notif.link);
    if (!destination) {
      setShowNotifications(false);
      toast.error('This notification link could not be opened safely.');
      return;
    }

    setSelectedNotification(null);
    setShowNotifications(false);
    navigate(destination);
    scrollToLinkedRoute(destination);
  };

  const markAllNotifsAsRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setNotifUnreadCount(0);
      setUnreadTotal((prev) => Math.max(0, prev - notifUnreadCount));
      void fetchNotifications();
      toast.success('All notifications marked as read');
    } catch {
      // Ignore
    }
  };

  const headerAttentionCount =
    badgeCounts.pendingVerifications +
    badgeCounts.pendingAdminApprovals +
    badgeCounts.pendingSupportQueue +
    badgeCounts.pendingWithdrawals;

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const closeMobileMenu = (_event, to) => {
    setMobileMenuOpen(false);
    scrollToLinkedRoute(to);
  };

  const handleHeaderNavigation = (to) => {
    setMobileMenuOpen(false);
    setShowUserMenu(false);
    setShowNotifications(false);
    scrollToLinkedRoute(to);
  };

  const handleRegisterNavigation = (event) => {
    event.preventDefault();
    setMobileMenuOpen(false);
    setShowUserMenu(false);
    setShowNotifications(false);
    navigate(`/register?restart=${Date.now()}`);
    scrollToLinkedRoute('/register');
  };

  const stopImpersonation = async () => {
    try {
      const response=await api.post('/auth/impersonation/return');
      await establishSession(response.data.data);
      toast.success('Returned to Super Admin session');navigate('/super-admin?tab=admin');
    } catch { toast.error('Please sign in again to return to your account.'); }
  };

  const clearAvatarLongPressTimer = () => {
    if (avatarLongPressTimerRef.current) {
      window.clearTimeout(avatarLongPressTimerRef.current);
      avatarLongPressTimerRef.current = null;
    }
  };

  const startAvatarLongPress = () => {
    clearAvatarLongPressTimer();
    avatarLongPressTriggeredRef.current = false;
    avatarLongPressTimerRef.current = window.setTimeout(() => {
      avatarLongPressTriggeredRef.current = true;
      setShowAvatarPopup(true);
      setShowUserMenu(false);
    }, 550);
  };

  const handleAvatarClick = (event) => {
    if (avatarLongPressTriggeredRef.current) {
      event.preventDefault();
      event.stopPropagation();
      avatarLongPressTriggeredRef.current = false;
    }
  };


return (
  <header
    className={`sticky top-0 z-50 w-full transition-all duration-500 ${
      scrolled
        ? 'bg-white/90 backdrop-blur-xl shadow-sm border-b border-gray-100/50'
        : 'bg-white shadow-sm'
    }`}
  >
    {isImpersonating && (
      <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 animate-fadeIn overflow-x-hidden">
        <div className="container mx-auto flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="text-amber-800 font-medium flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse-soft"></span>
            <span className="truncate">
              Impersonation Mode: Viewing as {user?.full_name || 'selected admin'}
            </span>
          </p>

          <button
            type="button"
            onClick={stopImpersonation}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 transition-all duration-200 hover:shadow-md shrink-0"
          >
            Return to Super Admin
          </button>
        </div>
      </div>
    )}

    {/* FIXED */}
    <div className="container mx-auto w-full max-w-full px-3 sm:px-4">
      {/* FIXED */}
      <div className="flex w-full min-w-0 items-center justify-between gap-2 h-16 md:h-20">

        {/* Logo */}
        <Link
          to="/"
          onClick={() => handleHeaderNavigation('/')}
          className="flex min-w-0 max-w-[55%] sm:max-w-none items-center gap-2 group sm:gap-3"
        >
          <span className="relative shrink-0">
            <img
              src="/rentalhub-mark.svg"
              alt="Amana RentalHub NG"
              className="h-9 shrink-0 object-contain transition-transform duration-300 group-hover:scale-105 md:h-12 lg:h-14"
            />

            {/* Everything unread, in one number, on the app mark. */}
            {isAuthenticated && unreadTotal > 0 && (
              <span
                className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white animate-scaleIn"
                aria-label={`${unreadTotal} unread`}
              >
                {unreadTotal > 99 ? '99+' : unreadTotal}
              </span>
            )}
          </span>

          {/* FIXED */}
          <span className="hidden min-w-0 flex-col leading-none sm:flex">
            <span className="amana-mark text-base md:text-lg">Amana</span>
            <span className="truncate text-xl font-extrabold text-primary-900 tracking-tight md:text-2xl">
              Amana RentalHub NG
            </span>
          </span>
        </Link>

        {/* Desktop Navigation */}
        <div className="hidden md:flex flex-col items-center justify-center">
          <nav className="flex items-center space-x-1" aria-label="Primary navigation">
            <NavLink to="/properties" label={t('header.browse')} />
            <NavLink to="/list-property" label={t('footer.list')} />
            <NavLink to="/about" label={t('footer.about_us')} />
            <NavLink to="/verify-case" label={t('header.verify_evidence')} />

            {isAuthenticated &&
              ['landlord', 'agent'].includes(user?.user_type) && (
                <NavLink
                  to="/my-properties"
                  label={t('header.my_properties')}
                />
              )}

            {isAuthenticated && user?.user_type === 'tenant' && (
              <NavLink
                to="/saved-properties"
                label={t('header.saved')}
              />
            )}
          </nav>
          <Link
            to="/verify-staff"
            onClick={() => handleHeaderNavigation('/verify-staff')}
            className="mt-0.5 rounded px-1.5 py-0.5 text-xs font-semibold text-primary-800 underline decoration-primary-600 underline-offset-4 transition-colors hover:text-primary-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 whitespace-nowrap"
          >
            Verify Staff Before Engaging Them
          </Link>
        </div>

        {/* Right side */}
        {/* FIXED */}
        <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-1.5 md:gap-4">

          {isAuthenticated ? (
            <>
              <Link
                to="/messages"
                onClick={() => handleHeaderNavigation('/messages')}
                className="relative p-2.5 text-gray-600 hover:text-primary-600 hover:bg-primary-50 rounded-xl transition-all duration-200 shrink-0"
                data-tour-id="header-messages"
              >
                <FaEnvelope className="text-lg" />

                {unreadMessages > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white animate-scaleIn">
                    {unreadMessages > 99
                      ? '99+'
                      : unreadMessages}
                  </span>
                )}
              </Link>

              {/* Headphone Support / Call Directory Button */}
              <HeadphoneSupportButton />

              {/* Notification Bell */}
              <div className="relative shrink-0" ref={notifRef} data-tour-id="header-notifications">
                <button
                  onClick={() =>
                    setShowNotifications(!showNotifications)
                  }
                  className="relative p-2.5 text-gray-600 hover:text-primary-600 hover:bg-primary-50 rounded-xl transition-all duration-200"
                  aria-label={t('header.notifications')}
                >
                  <FaBell className="text-lg" />

                  {(unreadTotal > 0 ||
                    headerAttentionCount > 0) && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white animate-scaleIn">
                      {unreadTotal + headerAttentionCount > 99
                        ? '99+'
                        : unreadTotal + headerAttentionCount}
                    </span>
                  )}
                </button>

                {showNotifications && (
                  <div className="fixed left-2 right-2 top-20 z-50 flex max-h-[70vh] w-auto max-w-[calc(100vw-16px)] origin-top-right animate-scaleIn flex-col rounded-2xl border border-gray-100 bg-white py-2 shadow-elevated-lg sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96">
                    <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2">
                      <h3 className="text-sm font-semibold text-gray-900">{t('header.notifications')}</h3>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={toggleSpokenNotifications}
                          className={`text-[11px] font-medium px-2 py-1 rounded-md border transition-colors ${spokenEnabled ? 'text-primary-700 bg-primary-50 border-primary-200' : 'text-gray-500 bg-gray-50 border-gray-200'}`}
                          title="Toggle spoken notifications"
                          aria-pressed={spokenEnabled}
                        >
                          {spokenEnabled ? 'Spoken: On' : 'Spoken: Off'}
                        </button>
                        {notifUnreadCount > 0 && (
                          <button
                            onClick={markAllNotifsAsRead}
                            className="text-xs font-medium text-primary-600 hover:text-primary-700"
                          >
                            {t('header.mark_all_read')}
                          </button>
                        )}
                      </div>
                    </div>

                    {spokenEnabled && unavailableLanguage && <p role="status" className="px-4 py-2 text-xs text-amber-800">{t('header.spoken_unavailable')}</p>}
                    {unreadMessages > 0 && <Link to="/messages" onClick={() => setShowNotifications(false)} className="flex items-center justify-between gap-3 border-b border-slate-100 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-900">
                      <span>{t('header.unread_messages', '{{count}} unread messages', { count: unreadMessages })}</span><FaEnvelope />
                    </Link>}
                    <NotificationSearchField value={notificationQuery} onChange={setNotificationQuery} />
                    <div className="flex-1 overflow-y-auto">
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
                                className={`cursor-pointer border-b border-gray-50 px-4 py-3 transition-colors hover:bg-gray-50 ${
                                  !notif.is_read ? 'bg-primary-50/40' : ''
                                }`}
                                onClick={() => openNotification(notif)}
                              >
                                <div className="flex items-start gap-3">
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-gray-900">{notif.title}</p>
                                    <p className="mt-0.5 truncate text-xs text-gray-600">{notif.message}</p>
                                    <p className="mt-1 text-[10px] text-gray-400">
                                      {new Date(notif.created_at).toLocaleDateString(undefined, {
                                        month: 'short',
                                        day: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </p>
                                  </div>
                                  {!notif.is_read && (
                                    <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary-500" />
                                  )}
                                </div>

                            {notif.link && (
                              <div className="mt-2 flex justify-end">
                                {(() => {
                                  const action = getNotificationAction(notif.link);
                                  const ActionIcon = action.icon;
                                  return (
                                    <Link
                                      to={notif.link}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setShowNotifications(false);
                                        scrollToLinkedRoute(notif.link);
                                      }}
                                      className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-primary-700"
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
              </div>

              {/* User Menu */}
              <div className="relative shrink-0" ref={menuRef} data-tour-id="header-user-menu">
                <button
                  onClick={() =>
                    setShowUserMenu((prev) => !prev)
                  }
                  className="flex items-center space-x-1 sm:space-x-2 px-2 sm:px-3 py-2 text-gray-700 hover:text-primary-600 hover:bg-primary-50 rounded-xl transition-all duration-200 max-w-full"
                >
                  <div className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br from-primary-500 to-primary-700 text-white flex items-center justify-center text-sm font-semibold shadow-sm shrink-0">
                    {user?.passport_photo_url ? (
                      <UserAvatar
                        photo={user.passport_photo_url}
                        name={user.full_name}
                        alt=""
                        className="w-full h-full object-cover cursor-pointer select-none"
                        draggable="false"
                        onPointerDown={startAvatarLongPress}
                        onPointerUp={clearAvatarLongPressTimer}
                        onPointerCancel={clearAvatarLongPressTimer}
                        onPointerLeave={clearAvatarLongPressTimer}
                        onClick={handleAvatarClick}
                        onContextMenu={(event) => event.preventDefault()}
                      />
                    ) : (
                      user?.full_name?.charAt(0)?.toUpperCase() || (
                        <FaUser />
                      )
                    )}
                  </div>

                  {/* FIXED */}
                  <span className="hidden lg:block text-sm font-medium truncate max-w-[140px]">
                    {user?.full_name}
                  </span>

                  <FaChevronDown
                    className={`hidden lg:block text-xs transition-transform duration-200 ${
                      showUserMenu ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showUserMenu && (
                  <div className="absolute right-0 z-50 mt-2 w-56 max-w-[90vw] bg-white rounded-2xl shadow-elevated-lg border border-gray-100 py-2 animate-scaleIn origin-top-right">
                    <div className="border-b border-gray-100 px-4 py-3">
                      <p className="truncate text-sm font-semibold text-gray-900">{user?.full_name}</p>
                      <p className="truncate text-xs text-gray-500">
                        {user?.email?.replace(/^(.)(.*)(@.*)$/, (_, first, middle, domain) =>
                          `${first}${'*'.repeat(Math.min(middle.length, 4))}${domain}`
                        )}
                      </p>
                    </div>

                    <Link
                      to={roleDashboardPath}
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-700"
                      onClick={() => handleHeaderNavigation(roleDashboardPath)}
                    >
                      <FaTachometerAlt className="text-xs text-primary-500" />
                      <span className="flex-1">{t('header.dashboard')}</span>
                      {headerAttentionCount > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                          {headerAttentionCount}
                        </span>
                      )}
                    </Link>

                    {entryFor(user) && <Link to={entryFor(user).path} className="block px-4 py-3 text-sm text-gray-700 hover:bg-primary-50" onClick={()=>handleHeaderNavigation(entryFor(user).path)}>{entryFor(user).view === 'owner' ? t('propertyProtection.product') : entryFor(user).title}</Link>}
                    <AssistedRegistrationCard onClick={() => handleHeaderNavigation('/admin/assisted-registration')} />
                    <Link to="/profile"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-700"
                      onClick={() => handleHeaderNavigation('/profile')}
                    >
                      <FaUser className="text-xs text-primary-500" />
                      <span>{t('header.profile')}</span>
                    </Link>

                    <Link
                      to="/applications"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-700"
                      onClick={() => handleHeaderNavigation('/applications')}
                    >
                      <FaFileAlt className="text-xs text-primary-500" />
                      <span>{t('header.applications')}</span>
                    </Link>

                    <Link
                      to="/verification-status"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-700"
                      onClick={() => handleHeaderNavigation('/verification-status')}
                    >
                      <FaIdCard className="text-xs text-primary-500" />
                      <span>{t('header.verification')}</span>
                    </Link>

                    {user?.user_type && !['tenant', 'landlord'].includes(user.user_type) && (
                      <Link
                        to="/my-staff-identity"
                        className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-primary-800 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-900"
                        onClick={() => handleHeaderNavigation('/my-staff-identity')}
                      >
                        <FaIdCard className="text-xs text-primary-600" />
                        <span>My Staff Identity</span>
                      </Link>
                    )}

                    <Link
                      to="/service-tracking"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-indigo-700 font-semibold transition-colors duration-150 hover:bg-indigo-50"
                      onClick={() => handleHeaderNavigation('/service-tracking')}
                    >
                      <FaCompass className="text-xs text-indigo-600" />
                      <span>Service Tracking Centre</span>
                    </Link>

                    <Link
                      to="/transportation/bookings"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-700"
                      onClick={() => handleHeaderNavigation('/transportation/bookings')}
                    >
                      <FaTruck className="text-xs text-primary-500" />
                      <span>Transportation Bookings</span>
                    </Link>

                    <Link
                      to="/transportation/driver"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-cyan-700 font-semibold transition-colors duration-150 hover:bg-cyan-50"
                      onClick={() => handleHeaderNavigation('/transportation/driver')}
                    >
                      <FaLocationArrow className="text-xs text-cyan-600" />
                      <span>Driver Operations Console</span>
                    </Link>

                    <Link
                      to="/fumigation-cleaning/bookings"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 transition-colors duration-150 hover:bg-primary-50 hover:text-primary-700"
                      onClick={() => handleHeaderNavigation('/fumigation-cleaning/bookings')}
                    >
                      <FaSprayCan className="text-xs text-primary-500" />
                      <span>Fumigation Bookings</span>
                    </Link>

                    <Link
                      to="/fumigation/team"
                      className="flex items-center gap-2 px-4 py-2.5 text-sm text-emerald-700 font-semibold transition-colors duration-150 hover:bg-emerald-50"
                      onClick={() => handleHeaderNavigation('/fumigation/team')}
                    >
                      <FaSprayCan className="text-xs text-emerald-600" />
                      <span>Fumigation Specialist Console</span>
                    </Link>

                    <div className="mt-1 border-t border-gray-100 pt-1">
                      <button
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-red-600 transition-colors duration-150 hover:bg-red-50"
                      >
                        <FaSignOutAlt className="text-xs" />
                        <span>{t('header.logout')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {selectedNotification && (
                <div
                  className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 backdrop-blur-sm"
                  onClick={() => setSelectedNotification(null)}
                >
                  <div
                    className="w-full max-w-lg animate-scaleIn rounded-2xl border border-gray-100 bg-white shadow-elevated-lg"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
                      <h3 className="min-w-0 pr-3 text-base font-semibold text-gray-900">
                        {selectedNotification.title}
                      </h3>
                      <button
                        onClick={() => setSelectedNotification(null)}
                        className="text-xl leading-none text-gray-400 hover:text-gray-600"
                        aria-label="Close notification"
                      >
                        &times;
                      </button>
                    </div>

                    <div className="px-6 py-4">
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">
                        {selectedNotification.message}
                      </p>
                      <p className="mt-4 text-xs text-gray-400">
                        {new Date(selectedNotification.created_at).toLocaleDateString(undefined, {
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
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
                              onClick={() => {
                                setSelectedNotification(null);
                                setShowNotifications(false);
                                scrollToLinkedRoute(selectedNotification.link);
                              }}
                              className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-primary-700"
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

              {showAvatarPopup && user?.passport_photo_url && (
                <div
                  className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
                  onClick={() => setShowAvatarPopup(false)}
                >
                  <div
                    className="relative w-full max-w-xl animate-scaleIn"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => setShowAvatarPopup(false)}
                      className="absolute -right-3 -top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white text-lg leading-none text-gray-600 shadow-md hover:text-gray-800"
                      aria-label="Close avatar preview"
                    >
                      &times;
                    </button>
                    <UserAvatar
                      photo={user.passport_photo_url}
                      name={user.full_name}
                      alt="Profile"
                      className="h-auto w-full rounded-2xl border-4 border-white shadow-2xl"
                    />
                  </div>
                </div>
              )}
            </>
          ) : (
            /* FIXED */
            <div className="hidden items-center gap-2 sm:flex md:gap-3 shrink-0">
              <Link
                to="/login"
                onClick={() => handleHeaderNavigation('/login')}
                className="px-3 md:px-4 py-2 text-sm font-medium text-gray-700 hover:text-primary-600 hover:bg-gray-50 rounded-xl transition-all duration-200 whitespace-nowrap"
              >
                {t('header.login')}
              </Link>

              <Link 
                to="/register"
                onClick={handleRegisterNavigation}
                className="px-4 md:px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-primary-600 to-primary-700 hover:from-primary-700 hover:to-primary-800 rounded-xl shadow-md hover:shadow-lg transition-all duration-300 transform hover:-translate-y-0.5 whitespace-nowrap"
              >
                {t('header.register')}
              </Link>
            </div>
          )}

          {/* Mobile menu toggle */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 text-gray-600 hover:text-primary-600 hover:bg-primary-50 rounded-xl transition-all duration-200 shrink-0"
            aria-label={t('header.toggle_mobile_menu')}
          >
            {mobileMenuOpen ? (
              <FaTimes className="text-lg" />
            ) : (
              <FaBars className="text-lg" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile/Tablet Staff Verification Link Directly Beneath Header Bar */}
      <div className="md:hidden border-t border-gray-100 py-1.5 text-center">
        <Link
          to="/verify-staff"
          onClick={() => handleHeaderNavigation('/verify-staff')}
          className="inline-block rounded px-2 py-0.5 text-xs font-semibold text-primary-800 underline decoration-primary-600 underline-offset-4 hover:text-primary-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
        >
          Verify Staff Before Engaging Them
        </Link>
      </div>

      {/* Mobile Menu */}
      <div
        className={`md:hidden overflow-hidden transition-all duration-300 ease-in-out ${
          mobileMenuOpen
            ? 'max-h-96 opacity-100 pb-4'
            : 'max-h-0 opacity-0'
        }`}
      >
        <div className="flex flex-col space-y-1 border-t border-gray-100 pt-3">
          <MobileNavLink
            to="/properties"
            label={t('header.browse')}
            onClick={closeMobileMenu}
          />

          <MobileNavLink
            to="/list-property"
            label={t('footer.list')}
            onClick={closeMobileMenu}
          />

          <MobileNavLink
            to="/about"
            label={t('footer.about_us')}
            onClick={closeMobileMenu}
          />

          <MobileNavLink
            to="/verify-case"
            label={t('Verify Evidence')}
            onClick={closeMobileMenu}
          />

          <Link
            to="/verify-staff"
            onClick={(e) => closeMobileMenu(e, '/verify-staff')}
            className="block rounded-lg px-3 py-2 text-sm font-semibold text-primary-800 underline decoration-primary-600 underline-offset-4 hover:bg-primary-50"
          >
            Verify Staff Before Engaging Them
          </Link>

          {isAuthenticated &&
            ['landlord', 'agent'].includes(user?.user_type) && (
              <MobileNavLink
                to="/my-properties"
                label={t('header.my_properties')}
                onClick={closeMobileMenu}
              />
            )}

          {isAuthenticated &&
            user?.user_type === 'tenant' && (
              <MobileNavLink
                to="/saved-properties"
                label={t('header.saved')}
                onClick={closeMobileMenu}
              />
            )}

          {isAuthenticated && (
            <MobileNavLink
              to={roleDashboardPath}
              label={t('header.dashboard')}
              onClick={closeMobileMenu}
            />
          )}

          {isAuthenticated && <AssistedRegistrationCard onClick={closeMobileMenu} className="block rounded-lg px-4 py-3 text-sm font-semibold text-gray-700 hover:bg-primary-50" />}
          {isAuthenticated && (
            <MobileNavLink
              to="/service-tracking"
              label="🛰️ Service Tracking Centre"
              onClick={closeMobileMenu}
            />
          )}

          {!isAuthenticated && (
            <>
              <MobileNavLink
                to="/login"
                label={t('header.login')}
                onClick={closeMobileMenu}
              />

              <MobileNavLink
                to="/register"
                label={t('header.register')}
                onClick={handleRegisterNavigation}
              />
            </>
          )}
        </div>
      </div>
    </div>
  </header>
);
};

const NavLink = ({ to, label }) => (
  <Link
    to={to}
    onClick={() => scrollToLinkedRoute(to)}
    className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-primary-600 hover:bg-primary-50 rounded-xl transition-all duration-200"
  >
    {label}
  </Link>
);

const MobileNavLink = ({ to, label, onClick }) => (
  <Link
    to={to}
    onClick={(event) => onClick?.(event, to)}
    className="px-4 py-3 text-sm font-medium text-gray-700 hover:text-primary-600 hover:bg-primary-50 rounded-xl transition-all duration-200"
  >
    {label}
  </Link>
);

export default Header;
