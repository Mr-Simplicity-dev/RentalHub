import DashboardKit from '../../components/common/DashboardKit';
import CustomerSupportTicketReport from '../../components/admin/CustomerSupportTicketReport';
import PropertyProtectionEntry from '../../components/common/PropertyProtectionEntry';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CommissionWithdrawalBanner from '../../components/admin/CommissionWithdrawalBanner';
import TwoFactorStep from '../../components/common/TwoFactorStep';
import {
  FaBell,
  FaCalendarDay,
  FaCalendarWeek,
  FaChartLine,
  FaCheckCircle,
  FaClock,
  FaCog,
  FaDownload,
  FaExclamationTriangle,
  FaEye,
  FaFileInvoice,
  FaHistory,
  FaMoneyBill,
  FaRandom,
  FaRegStar,
  FaSyncAlt,
  FaTimesCircle,
  FaUserShield,
} from 'react-icons/fa';
import { useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { useAuth } from '../../hooks/useAuth';
import PropertyRequestWorkflowPanel from '../../components/admin/PropertyRequestWorkflowPanel';
import TenancyWorkflowPanel from '../../components/admin/TenancyWorkflowPanel';
import SupportTicketWorkspace from '../../components/admin/SupportTicketWorkspace';
import SupportGovernancePanel from '../../components/admin/SupportGovernancePanel';
import TicketConversationModal from '../../components/common/TicketConversationModal';

// Lazy-loaded on purpose: SupportVoiceDesk pulls in the Twilio Voice SDK via
// useTwilioVoice. Evaluating that at chunk-load time caused a TDZ crash
// ("Cannot access ... before initialization") on first navigation; loading it
// only when the Voice tab is opened keeps the heavy dependency out of the
// chunk's top-level evaluation.
const SupportVoiceDesk = lazy(() => import('../../components/admin/SupportVoiceDesk'));
const VoiceOperationsPanel = lazy(() => import('../../components/admin/VoiceOperationsPanel'));
import LawyerDirectoryPanel from '../../components/admin/LawyerDirectoryPanel';

// Utility functions
const badgeClass = (status) => {
  if (status === 'approved' || status === 'success' || status === 'active') return 'bg-green-100 text-green-700';
  if (status === 'rejected' || status === 'failed' || status === 'inactive') return 'bg-red-100 text-red-700';
  if (status === 'pending' || status === 'warning') return 'bg-amber-100 text-amber-700';
  return 'bg-slate-100 text-slate-700';
};

const formatCurrency = (amount) => {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 0,
  }).format(amount);
};

const formatDate = (dateString) => {
  return new Date(dateString).toLocaleString('en-NG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const SuperSupportAdminDashboard = () => {
  const location = useLocation();
  const previousTabRef = useRef('');
  const { socket } = useSocket();
  const { user } = useAuth();
  // State management
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dashboardData, setDashboardData] = useState({
    overview: {},
    migrationQueue: [],
    auditLogs: [],
    supportTickets: [],
    systemAlerts: [],
    performanceMetrics: {},
    userActivity: [],
    financialOverview: {},
  });

  const [filters, setFilters] = useState({
    status: 'all',
    dateRange: 'today',
    state: '',
    userType: '',
    priority: '',
  });

  const [activeTab, setActiveTab] = useState('overview');
  const [selectedItem, setSelectedItem] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [modalType, setModalType] = useState('');

  const isModalOpen = showModal;
  const [activityLogs, setActivityLogs] = useState([]);
  const [adminPool, setAdminPool] = useState([]);

  const loadActivityLogs = useCallback(async () => {
    try {
      const res = await api.get('/support/activity');
      if (res.data?.success) setActivityLogs(res.data.data || []);
    } catch { /* ignore */ }
  }, []);

  const loadAdminPool = useCallback(async () => {
    try {
      const res = await api.get('/support/admin-pool');
      if (res.data?.success) setAdminPool(res.data.data || []);
    } catch { /* ignore */ }
  }, []);

  const promoteToLead = async (userId) => {
    try {
      const res = await api.patch(`/support/admin-pool/${userId}/lead`);
      if (res.data?.success) {
        toast.success('Promoted to Lead');
        loadAdminPool();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to promote');
    }
  };

  // ── Withdrawal review tickets (real data) ───────────────────────────────
  const [pendingWithdrawals, setPendingWithdrawals] = useState([]);
  const [withdrawalLoading, setWithdrawalLoading] = useState(false);
  const [withdrawalError, setWithdrawalError] = useState('');
  const [withdrawalDecision, setWithdrawalDecision] = useState({
    open: false,
    withdrawal: null,
    action: '',
    note: '',
  });
  const [withdrawalActionLoadingIds, setWithdrawalActionLoadingIds] = useState([]);
  const [decisionTwoFactor, setDecisionTwoFactor] = useState(null);
  const [governancePolicies, setGovernancePolicies] = useState(null);
  const [satisfactionStats, setSatisfactionStats] = useState({ avg: 0, count: 0, loaded: false });

  const fetchWithdrawalTickets = useCallback(async () => {
    setWithdrawalLoading(true);
    setWithdrawalError('');
    try {
      const res = await api.get('/financial-admin/withdrawals/pending');
      const data = res.data?.data;
      if (Array.isArray(data)) {
        setPendingWithdrawals(data);
      } else {
        setPendingWithdrawals(data?.pending || []);
      }
    } catch (error) {
      setWithdrawalError(error.response?.data?.message || 'Unable to load pending withdrawals');
    } finally {
      setWithdrawalLoading(false);
    }
  }, []);

  const openWithdrawalDecision = (withdrawal, action) => {
    setWithdrawalDecision({
      open: true,
      withdrawal,
      action,
      note: action === 'approve' ? 'Approved via Super Support review' : '',
    });
  };

  const closeWithdrawalDecision = () => {
    setWithdrawalDecision({ open: false, withdrawal: null, action: '', note: '' });
  };

  const submitWithdrawalDecision = async () => {
    const { withdrawal, action, note } = withdrawalDecision;
    if (!withdrawal || !action) return;

    if (action === 'reject' && !String(note || '').trim()) {
      toast.error('Add a rejection reason before rejecting this withdrawal');
      return;
    }

    setWithdrawalActionLoadingIds((prev) => [...prev, withdrawal.id]);
    try {
      await api.post(`/financial-admin/withdrawals/${withdrawal.id}/${action}`, {
        admin_note: String(note || '').trim(),
      });
      toast.success(
        action === 'approve'
          ? 'Withdrawal approved and payout initiated'
          : 'Withdrawal rejected and funds returned'
      );
      closeWithdrawalDecision();
      await fetchWithdrawalTickets();
    } catch (error) {
      if (error?.response?.status === 428 && error?.response?.data?.code === 'OTP_REQUIRED') {
        setDecisionTwoFactor({
          method: error.response.data.method === 'totp' ? 'totp' : 'sms',
          withdrawal,
          action,
          note: String(note || '').trim(),
        });
      } else {
        toast.error(error.response?.data?.message || `Failed to ${action} withdrawal`);
      }
    } finally {
      setWithdrawalActionLoadingIds((prev) => prev.filter((id) => id !== withdrawal.id));
    }
  };

  const verifyDecisionTwoFactor = async (code) => {
    const current = decisionTwoFactor;
    try {
      await api.post(`/financial-admin/withdrawals/${current.withdrawal.id}/${current.action}`, {
        admin_note: current.note,
        ...(current.method === 'totp' ? { totp_code: code } : { otp: code }),
      });
      toast.success(
        current.action === 'approve'
          ? 'Withdrawal approved and payout initiated'
          : 'Withdrawal rejected and funds returned'
      );
      setDecisionTwoFactor(null);
      closeWithdrawalDecision();
      await fetchWithdrawalTickets();
    } catch (error) {
      throw error;
    }
  };

  const loadGovernancePolicies = useCallback(async () => {
    try {
      const res = await api.get('/support/governance/policies');
      setGovernancePolicies(res.data?.data || null);
    } catch { /* ignore */ }
  }, []);

  const loadSatisfaction = useCallback(async () => {
    try {
      const res = await api.get('/super/platform-ratings');
      const ratings = res.data?.data?.ratings || [];
      const approved = ratings.filter((r) => r.status === 'approved' && Number(r.rating) > 0);
      const avg = approved.length
        ? approved.reduce((sum, r) => sum + Number(r.rating), 0) / approved.length
        : 0;
      setSatisfactionStats({ avg, count: approved.length, loaded: true });
    } catch {
      setSatisfactionStats((prev) => ({ ...prev, loaded: true }));
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'activity') loadActivityLogs();
    if (activeTab === 'pool') loadAdminPool();
  }, [activeTab, loadActivityLogs, loadAdminPool]);

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const resetFilters = () => {
    setFilters({
      status: 'all',
      dateRange: 'today',
      state: '',
      userType: '',
      priority: '',
      search: '',
    });
  };

  const openModal = (type, item = null) => {
    if (type === 'system-config' || type === 'notification-settings') {
      setPolicyDraft({
        sla_due_soon_hours: governancePolicies?.sla_due_soon_hours ?? 2,
        escalation_acknowledgement_hours: governancePolicies?.escalation_acknowledgement_hours ?? 4,
        department_resolution_hours: governancePolicies?.department_resolution_hours ?? 24,
        notify_super_admin_on_breach: governancePolicies?.notify_super_admin_on_breach !== false,
      });
    }
    if (type === 'view-report' && item?.name) {
      const preview = buildQuickReport(item.name);
      setReportPreview({ count: preview.count, filename: preview.filename, needsFetch: preview.needsFetch });
    }
    if (type === 'configure-alerts') {
      loadAlertConfig();
    }
    setModalType(type);
    setSelectedItem(item);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setModalType('');
    setSelectedItem(null);
  };

  const queueStats = useMemo(() => {
    const queue = dashboardData?.migrationQueue || [];
    return {
      total: queue.length,
      pending: queue.filter((item) => item.status === 'pending').length,
      approved: queue.filter((item) => item.status === 'approved').length,
      rejected: queue.filter((item) => item.status === 'rejected').length,
      outgoingPending: queue.filter((item) => item.outgoing_status === 'pending').length,
      incomingPending: queue.filter((item) => item.incoming_status === 'pending').length,
    };
  }, [dashboardData?.migrationQueue]);

  // Load dashboard data
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const loadDashboardData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true); else setRefreshing(true);
    const f = filtersRef.current;

    const safeGet = async (url, fallback = null) => {
      try { return await api.get(url); } catch { return fallback; }
    };

    const [queueRes, auditRes, ticketsRes, alertsRes, metricsRes, finStatsRes, stateAdminPerfRes] = await Promise.all([
      safeGet(`/state-migrations/support/queue?stage=all&status=${f.status}`, { data: { data: [] } }),
      safeGet(`/state-migrations/support/audit?status=${f.status}`, { data: { data: [] } }),
      safeGet('/support/tickets', { data: { data: [] } }),
      safeGet('/property-alerts/admin/requests?limit=50', null),
      safeGet('/dashboard/metrics', { data: { data: {} } }),
      safeGet('/financial-admin/stats/realtime', { data: { data: {} } }),
      safeGet('/financial-admin/performance/state-admins', { data: { data: [], statistics: null } }),
    ]);

    // Real commission/financial figures (no mock data):
    // - totalRevenue: completed payments over the last 30 days
    // - pendingPayments: pending admin commissions
    // - processedPayments: withdrawn commissions
    const finStats = finStatsRes?.data?.data || {};
    const monthAmount = (finStats.month || []).reduce(
      (sum, item) => sum + Number(item.month_amount || 0),
      0
    );
    const perfStatistics = stateAdminPerfRes?.data?.statistics || {};
    const pendingCommissions = Number(perfStatistics.total_pending_commissions || 0);
    const withdrawnCommissions = Number(perfStatistics.total_withdrawn_amount || 0);

    const alertsList = Array.isArray(alertsRes?.data)
      ? alertsRes.data
      : Array.isArray(alertsRes?.data?.data)
        ? alertsRes.data.data
        : [];

    setDashboardData({
      overview: {
        totalRequests: queueRes?.data?.data?.length || 0,
        pendingApprovals: queueRes?.data?.data?.filter(item => item.status === 'pending').length || 0,
        resolvedTickets: ticketsRes?.data?.data?.filter(ticket => ticket.status === 'resolved').length || 0,
        activeAlerts: alertsList.length,
        systemHealth: null,
        responseTime: null,
      },
      migrationQueue: queueRes?.data?.data || [],
      auditLogs: auditRes?.data?.data || [],
      supportTickets: ticketsRes?.data?.data || [],
      systemAlerts: alertsList,
      performanceMetrics: metricsRes?.data?.data || {},
      userActivity: [],
      financialOverview: {
        totalRevenue: monthAmount,
        pendingPayments: pendingCommissions,
        processedPayments: withdrawnCommissions,
        avgTransaction: monthAmount > 0 && (finStats.month || []).length > 0
          ? Math.round(monthAmount / finStats.month.length)
          : 0,
      },
    });

    if (isInitial) setLoading(false); else setRefreshing(false);
  }, []);

  useEffect(() => {
    loadDashboardData(true);
    loadGovernancePolicies();
    loadSatisfaction();
    loadActivityLogs();
    loadAdminPool();
  }, [loadDashboardData, loadGovernancePolicies, loadSatisfaction, loadActivityLogs, loadAdminPool]);

  useEffect(() => {
    const tab = new URLSearchParams(location.search).get('tab');
    const allowedTabs = ['overview', 'queue', 'property_requests', 'audit', 'tickets', 'escalations', 'alerts', 'reports', 'activity', 'pool', 'voice', 'voice_ops', 'lawyers'];
    if (tab && allowedTabs.includes(tab)) {
      setActiveTab(tab);
      return;
    }
    setActiveTab('overview');
  }, [location.search]);

  useEffect(() => {
    if (previousTabRef.current === activeTab) return;
    previousTabRef.current = activeTab;

    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
      }, 0);
    }
  }, [activeTab]);

  // Socket listeners for real-time ticket updates
  useEffect(() => {
    if (!socket) return;
    const refresh = () => loadDashboardData();
    socket.on('ticket:new_reply', refresh);
    socket.on('ticket:created', refresh);
    socket.on('ticket:updated', refresh);
    return () => {
      socket.off('ticket:new_reply', refresh);
      socket.off('ticket:created', refresh);
      socket.off('ticket:updated', refresh);
    };
  }, [socket, loadDashboardData]);

  // Quick action handlers
  const handleQuickAction = async (action, data) => {
    try {
      switch (action) {
        case 'approve':
          await api.patch(`/state-migrations/${data.id}/super-review`, {
            decision: 'approved',
            review_note: 'Approved via quick action',
          });
          toast.success('Request approved successfully');
          break;
        case 'reject':
          await api.patch(`/state-migrations/${data.id}/super-review`, {
            decision: 'rejected',
            review_note: 'Rejected via quick action',
          });
          toast.success('Request rejected successfully');
          break;
        case 'escalate':
          await api.post('/support/tickets/escalate', { ticketId: data.id });
          toast.success('Ticket escalated');
          break;
        case 'resolve':
          await api.patch(`/support/tickets/${data.id}/resolve`);
          toast.success('Ticket resolved');
          break;
        default:
          break;
      }
      loadDashboardData();
    } catch (error) {
      toast.error('Action failed');
    }
  };

  const handleTicketUpdated = (updatedTicket) => {
    if (!updatedTicket) return;
    loadDashboardData();
  };

  // Export functions
  const downloadCsv = (filename, data) => {
    if (!data.length) {
      toast.error('No data available for export');
      return;
    }

    const headers = Object.keys(data[0]);
    const csvContent = [
      headers.join(','),
      ...data.map((row) =>
        headers
          .map((header) => `"${String(row[header] ?? '').replace(/"/g, '""')}"`)
          .join(',')
      ),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportData = (type) => {
    let data = [];
    let filename = '';
    
    switch (type) {
      case 'queue':
        data = dashboardData.migrationQueue;
        filename = 'migration-queue-export.csv';
        break;
      case 'audit':
        data = dashboardData.auditLogs;
        filename = 'audit-logs-export.csv';
        break;
      case 'tickets':
        data = dashboardData.supportTickets;
        filename = 'support-tickets-export.csv';
        break;
      default:
        return;
    }

    downloadCsv(filename, data);
  };

  // Report generation (real data + optional date range)
  const [reportType, setReportType] = useState('tickets');
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');

  const generateReport = () => {
    let source = [];
    let filename = '';

    if (reportType === 'tickets') {
      source = dashboardData.supportTickets;
      filename = 'support-tickets-report.csv';
    } else if (reportType === 'queue') {
      source = dashboardData.migrationQueue;
      filename = 'migration-queue-report.csv';
    } else if (reportType === 'audit') {
      source = dashboardData.auditLogs;
      filename = 'audit-logs-report.csv';
    }

    let rows = source;
    if (reportStartDate || reportEndDate) {
      rows = source.filter((row) => {
        const ts = row.created_at ? new Date(row.created_at).getTime() : null;
        if (!ts) return true;
        if (reportStartDate && ts < new Date(reportStartDate).getTime()) return false;
        if (reportEndDate && ts > new Date(reportEndDate).getTime() + 86399999) return false;
        return true;
      });
    }

    downloadCsv(filename, rows);
  };

  // Governance policy editor (real GET/PUT /support/governance/policies)
  const [policyDraft, setPolicyDraft] = useState({
    sla_due_soon_hours: 2,
    escalation_acknowledgement_hours: 4,
    department_resolution_hours: 24,
    notify_super_admin_on_breach: true,
  });
  const [savingPolicies, setSavingPolicies] = useState(false);
  const [adminSearch, setAdminSearch] = useState('');

  const saveGovernancePolicies = async () => {
    setSavingPolicies(true);
    try {
      await api.put('/support/governance/policies', policyDraft);
      setGovernancePolicies(policyDraft);
      toast.success('Governance policies updated');
      closeModal();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update policies');
    } finally {
      setSavingPolicies(false);
    }
  };

  const filteredAdminPool = useMemo(() => {
    if (!adminSearch) return adminPool;
    const q = adminSearch.toLowerCase();
    return adminPool.filter(
      (admin) =>
        String(admin.full_name || '').toLowerCase().includes(q) ||
        String(admin.email || '').toLowerCase().includes(q) ||
        String(admin.assigned_state || '').toLowerCase().includes(q)
    );
  }, [adminPool, adminSearch]);

  // Quick reports + alert details (real data)
  const [reportPreview, setReportPreview] = useState({ count: 0, filename: '', needsFetch: false });
  const [downloadingReport, setDownloadingReport] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);

  const buildQuickReport = (name) => {
    const defs = {
      'Daily Migration Summary': { type: 'queue', days: 1, filename: 'daily-migration-summary.csv' },
      'Weekly Performance Report': { type: 'tickets', days: 7, filename: 'weekly-performance-report.csv' },
      'Monthly Audit Trail': { type: 'audit', days: 30, filename: 'monthly-audit-trail.csv' },
      'Quarterly Financial Review': { type: 'finance', days: 90, filename: 'quarterly-financial-review.csv' },
    };
    const def = defs[name];
    if (!def) return { count: 0, filename: '', needsFetch: false };
    if (def.type === 'finance') return { count: null, filename: def.filename, needsFetch: true };

    const since = Date.now() - def.days * 86400000;
    const source =
      def.type === 'queue'
        ? dashboardData.migrationQueue
        : def.type === 'tickets'
          ? dashboardData.supportTickets
          : dashboardData.auditLogs;
    const rows = source.filter((r) => (r.created_at ? new Date(r.created_at).getTime() >= since : true));
    return { count: rows.length, filename: def.filename, rows, needsFetch: false };
  };

  const downloadQuickReport = async (report) => {
    const preview = buildQuickReport(report.name);
    setDownloadingReport(true);
    try {
      if (preview.needsFetch) {
        const res = await api.get('/financial-admin/transactions?limit=200');
        const tx = res.data?.data || [];
        downloadCsv(preview.filename, tx);
      } else {
        downloadCsv(preview.filename, preview.rows || []);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to generate report');
    } finally {
      setDownloadingReport(false);
    }
  };

  const loadAlertConfig = useCallback(async () => {
    try {
      const res = await api.get('/property-alerts/config');
      setAlertConfig(res.data?.data || null);
    } catch { /* ignore */ }
  }, []);

  const commissionCheck = useMemo(() => {
    const totalRevenue = Number(dashboardData?.financialOverview?.totalRevenue || 0);
    const pending = Number(dashboardData?.financialOverview?.pendingPayments || 0);
    const ratio = totalRevenue > 0 ? (pending / totalRevenue) * 100 : 0;

    if (ratio >= 25) {
      return {
        label: 'Commission Check: Needs Attention',
        chipClass: 'bg-red-100 text-red-700',
        toneClass: 'border-red-200 bg-red-50',
      };
    }

    if (ratio >= 10) {
      return {
        label: 'Commission Check: Monitor',
        chipClass: 'bg-amber-100 text-amber-700',
        toneClass: 'border-amber-200 bg-amber-50',
      };
    }

    return {
      label: 'Commission Check: Healthy',
      chipClass: 'bg-green-100 text-green-700',
      toneClass: 'border-green-200 bg-green-50',
    };
  }, [dashboardData]);

  // Real support metrics for the Reports tab
  const ticketResolution = useMemo(() => {
    const tickets = dashboardData?.supportTickets || [];
    const resolved = tickets.filter((t) => t.status === 'resolved').length;
    const rate = tickets.length ? Math.round((resolved / tickets.length) * 1000) / 10 : 0;
    return { total: tickets.length, resolved, rate };
  }, [dashboardData?.supportTickets]);

  const avgSlaWindow = useMemo(() => {
    const tickets = dashboardData?.supportTickets || [];
    const open = tickets.filter((t) => t.status !== 'resolved' && t.sla_due_at && t.created_at);
    if (!open.length) return null;
    const totalMs = open.reduce(
      (sum, t) => sum + (new Date(t.sla_due_at).getTime() - new Date(t.created_at).getTime()),
      0
    );
    return Math.max(0, Math.round((totalMs / open.length / 3600000) * 10) / 10);
  }, [dashboardData?.supportTickets]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Loading Customer Support…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-admin-50 via-white to-admin-100/40 p-4 sm:p-6">
      {decisionTwoFactor && (
        <TwoFactorStep
          method={decisionTwoFactor.method}
          onVerified={verifyDecisionTwoFactor}
          onCancel={() => setDecisionTwoFactor(null)}
        />
      )}
      <div className="mx-auto max-w-7xl">
        <div className="space-y-6">
<DashboardKit
          title="National Support"
          scope="Nigeria"
          actions={[{ label: 'Overview', onClick: () => setActiveTab('overview') }, { label: 'Queue', onClick: () => setActiveTab('queue') }, { label: 'Tickets', onClick: () => setActiveTab('tickets') }, { label: 'Escalations', onClick: () => setActiveTab('escalations') }]}
          alert={{ message: 'Review support escalations and alerts', onClick: () => setActiveTab('escalations') }}
          services={[{ label: 'Property Requests', onClick: () => setActiveTab('property_requests') }, { label: 'Alerts', onClick: () => setActiveTab('alerts') }, { label: 'Reports', onClick: () => setActiveTab('reports') }, { label: 'Voice Desk', onClick: () => setActiveTab('voice') }, { label: 'Admin Pool', onClick: () => setActiveTab('pool') }, { label: 'Audit Logs', onClick: () => setActiveTab('audit') }, { label: 'Activity', onClick: () => setActiveTab('activity') }, { label: 'Lawyers', onClick: () => setActiveTab('lawyers') }]}
          promo={{ title: 'One national support desk', body: 'Queue approvals, ticket resolution and alert monitoring.', cta: 'Open tickets', onClick: () => setActiveTab('tickets') }}
        />
              <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold text-gray-900">Customer Support</h1>
          <p className="mt-1 text-sm font-semibold text-gray-700">National Support</p>
        <p className="mt-1 text-gray-600">
          Operational overview for queue approvals, ticket resolution, and system alert monitoring.
        </p>
        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={() => loadDashboardData()}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <FaSyncAlt size={14} className={refreshing ? 'animate-spin' : ''} /> {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          {refreshing && <span className="text-xs text-slate-400 animate-pulse">Syncing data...</span>}
        </div>
      </div>
      <PropertyProtectionEntry />

      {/* Commission Withdrawal Banner */}
      <CommissionWithdrawalBanner />

      <div className={`rounded-xl border p-4 ${commissionCheck.toneClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Commission Health</p>
            <p className="mt-1 text-sm text-slate-700">Quick indicator for pending vs processed commission-related payouts.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${commissionCheck.chipClass}`}>
              {commissionCheck.label}
            </span>
            <button
              onClick={() => {
                fetchWithdrawalTickets();
                openModal('withdrawal-review');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Review Withdrawal Tickets
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 text-sm md:grid-cols-3">
          <div className="rounded-lg bg-white/70 p-3">
            <p className="text-xs text-slate-500">Pending Payout Exposure</p>
            <p className="mt-1 font-semibold text-slate-900">{formatCurrency(dashboardData?.financialOverview?.pendingPayments || 0)}</p>
          </div>
          <div className="rounded-lg bg-white/70 p-3">
            <p className="text-xs text-slate-500">Processed Payouts</p>
            <p className="mt-1 font-semibold text-slate-900">{formatCurrency(dashboardData?.financialOverview?.processedPayments || 0)}</p>
          </div>
          <div className="rounded-lg bg-white/70 p-3">
            <p className="text-xs text-slate-500">Total Revenue Baseline</p>
            <p className="mt-1 font-semibold text-slate-900">{formatCurrency(dashboardData?.financialOverview?.totalRevenue || 0)}</p>
          </div>
        </div>
      </div>

      {/* Tab Navigation Bar */}
      <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {[
          { key: 'overview', label: 'Governance & Overview' },
          { key: 'queue', label: 'Migration Queue' },
          { key: 'property_requests', label: 'Property Requests' },
          { key: 'tickets', label: 'Support Tickets' },
          { key: 'escalations', label: 'Escalations' },
          { key: 'alerts', label: 'Alerts' },
          { key: 'audit', label: 'Audit Logs' },
          { key: 'reports', label: 'Reports' },
          { key: 'activity', label: 'Activity Feed' },
          { key: 'pool', label: 'Admin Pool' },
          { key: 'voice', label: 'Voice Desk' },
          { key: 'voice_ops', label: 'Voice Ops' },
          { key: 'lawyers', label: 'Lawyer Directory' },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === tab.key
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Always-mounted governance panel (hidden when not on overview tab) */}
      <div className={activeTab === 'overview' ? '' : 'hidden'}>
        <SupportGovernancePanel />
      </div>

      {/* Overview Tab */}
      {activeTab === 'overview' && (
        <div className="super-support-overview-section space-y-6">
          <CustomerSupportTicketReport />
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Overview</h3>
                <p className="mt-1 text-sm text-slate-600">
                  Queue approvals, ticket resolution, and system alert monitoring.
                </p>
              </div>
              <button
                onClick={loadDashboardData}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <FaSyncAlt size={14} /> Refresh Overview
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">Total Migration Requests</p>
                <p className="mt-2 text-2xl font-bold text-slate-900">{dashboardData?.overview?.totalRequests || 0}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-amber-50 p-4">
                <p className="text-xs font-medium text-amber-700">Pending Approvals</p>
                <p className="mt-2 text-2xl font-bold text-amber-800">{dashboardData?.overview?.pendingApprovals || 0}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-red-50 p-4">
                <p className="text-xs font-medium text-red-700">Active Alerts</p>
                <p className="mt-2 text-2xl font-bold text-red-800">{dashboardData?.overview?.activeAlerts || 0}</p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-4">
                <p className="text-xs font-medium text-slate-500">System Health</p>
                <p className="mt-2 text-xl font-semibold text-slate-900">{dashboardData?.overview?.systemHealth || 'N/A'}</p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() => setActiveTab('queue')}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Open Migration Queue
              </button>
              <button
                onClick={() => setActiveTab('property_requests')}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Open Property Requests
              </button>
              <button
                onClick={() => setActiveTab('tickets')}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Open Support Tickets
              </button>
              <button
                onClick={() => setActiveTab('alerts')}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Open System Alerts
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'property_requests' && (
        <div className="space-y-6">
          <PropertyRequestWorkflowPanel
            mode="support"
            title="Tenant Property Request Review"
          />
          <TenancyWorkflowPanel title="Super Support Tenancy Grace and Refund Enablement" />
        </div>
      )}

     {/* Migration Queue Tab */}
        {activeTab === 'queue' && (
          <div className="super-support-migration-section rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                       <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Migration Queue</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportData('queue')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FaDownload size={14} /> Export CSV
                </button>
                <button
                  onClick={loadDashboardData}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FaSyncAlt size={14} /> Refresh
                </button>
              </div>
            </div>

            {/* Queue Filters */}
            <div className="mb-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  value={filters.status}
                  onChange={(e) => handleFilterChange('status', e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending Only</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>

                <select
                  value={filters.state}
                  onChange={(e) => handleFilterChange('state', e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                >
                  <option value="">All States</option>
                  <option value="Abia">Abia</option>
                  <option value="Adamawa">Adamawa</option>
                  <option value="Akwa Ibom">Akwa Ibom</option>
                  <option value="Anambra">Anambra</option>
                  <option value="Bauchi">Bauchi</option>
                  <option value="Bayelsa">Bayelsa</option>
                  <option value="Benue">Benue</option>
                  <option value="Borno">Borno</option>
                  <option value="Cross River">Cross River</option>
                  <option value="Delta">Delta</option>
                  <option value="Ebonyi">Ebonyi</option>
                  <option value="Edo">Edo</option>
                  <option value="Ekiti">Ekiti</option>
                  <option value="Enugu">Enugu</option>
                  <option value="FCT">FCT</option>
                  <option value="Gombe">Gombe</option>
                  <option value="Imo">Imo</option>
                  <option value="Jigawa">Jigawa</option>
                  <option value="Kaduna">Kaduna</option>
                  <option value="Kano">Kano</option>
                  <option value="Katsina">Katsina</option>
                  <option value="Kebbi">Kebbi</option>
                  <option value="Kogi">Kogi</option>
                  <option value="Kwara">Kwara</option>
                  <option value="Lagos">Lagos</option>
                  <option value="Nasarawa">Nasarawa</option>
                  <option value="Niger">Niger</option>
                  <option value="Ogun">Ogun</option>
                  <option value="Ondo">Ondo</option>
                  <option value="Osun">Osun</option>
                  <option value="Oyo">Oyo</option>
                  <option value="Plateau">Plateau</option>
                  <option value="Rivers">Rivers</option>
                  <option value="Sokoto">Sokoto</option>
                  <option value="Taraba">Taraba</option>
                  <option value="Yobe">Yobe</option>
                  <option value="Zamfara">Zamfara</option>
                  </select>

                <select
                  value={filters.userType}
                  onChange={(e) => handleFilterChange('userType', e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                >
                  <option value="">All User Types</option>
                  <option value="tenant">Tenant</option>
                  <option value="landlord">Landlord</option>
                  <option value="agent">Agent</option>
                  <option value="lawyer">Lawyer</option>
                </select>

                <button
                  onClick={resetFilters}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Reset Filters
                </button>
              </div>
            </div>

            {/* Queue Statistics */}
            <div className="mb-6 grid grid-cols-2 md:grid-cols-6 gap-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
                <p className="text-xs font-medium text-slate-500">Total</p>
                <p className="text-lg font-bold text-slate-900">{queueStats.total}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
                <p className="text-xs font-medium text-slate-500">Pending</p>
                <p className="text-lg font-bold text-amber-600">{queueStats.pending}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
                <p className="text-xs font-medium text-slate-500">Approved</p>
                <p className="text-lg font-bold text-green-600">{queueStats.approved}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
                <p className="text-xs font-medium text-slate-500">Rejected</p>
                <p className="text-lg font-bold text-red-600">{queueStats.rejected}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
                <p className="text-xs font-medium text-slate-500">Outgoing Pending</p>
                <p className="text-lg font-bold text-blue-600">{queueStats.outgoingPending}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
                <p className="text-xs font-medium text-slate-500">Incoming Pending</p>
                <p className="text-lg font-bold text-purple-600">{queueStats.incomingPending}</p>
              </div>
            </div>

            {/* Queue Table */}
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Applicant
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Route
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Status
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Created
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {dashboardData.migrationQueue.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="px-4 py-8 text-center text-sm text-slate-500">
                        No migration requests found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    dashboardData.migrationQueue.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-4 py-3">
                          <div>
                            <p className="text-sm font-medium text-slate-900">{item.user_name}</p>
                            <p className="text-xs text-slate-500">{item.user_type}</p>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex items-center gap-2">
                            <FaRandom className="text-slate-400" size={12} />
                            <span className="text-sm text-slate-900">
                              {item.from_state} → {item.to_state}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">{item.reason}</p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            <span className={`rounded-full px-2 py-1 text-xs font-medium ${badgeClass(item.status)}`}>
                              Final: {item.status}
                            </span>
                            <span className={`rounded-full px-2 py-1 text-xs font-medium ${badgeClass(item.outgoing_status)}`}>
                              Out: {item.outgoing_status}
                            </span>
                            <span className={`rounded-full px-2 py-1 text-xs font-medium ${badgeClass(item.incoming_status)}`}>
                              In: {item.incoming_status}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-sm text-slate-500">
                          {formatDate(item.created_at)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => openModal('view-details', item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <FaEye size={12} /> View
                            </button>
                            {item.status === 'pending' && (
                              <>
                                <button
                                  onClick={() => handleQuickAction('approve', item)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-2 py-1 text-xs font-medium text-white hover:bg-green-700"
                                >
                                  <FaCheckCircle size={12} /> Approve
                                </button>
                                <button
                                  onClick={() => handleQuickAction('reject', item)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                                >
                                  <FaTimesCircle size={12} /> Reject
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {dashboardData.migrationQueue.length > 0 && (
              <div className="mt-4 flex items-center justify-between">
                <p className="text-sm text-slate-600">
                  Showing {dashboardData.migrationQueue.length} of {queueStats.total} requests
                </p>
                <div className="flex gap-2">
                  <button className="rounded-lg border border-slate-300 px-3 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    Previous
                  </button>
                  <button className="rounded-lg border border-slate-300 px-3 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Audit Trail Tab */}
        {activeTab === 'audit' && (
          <div className="super-support-audit-section rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Audit Trail</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportData('audit')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FaDownload size={14} /> Export CSV
                </button>
                <button
                  onClick={loadDashboardData}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FaSyncAlt size={14} /> Refresh
                </button>
              </div>
            </div>

            {/* Audit Filters */}
            <div className="mb-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="Search by applicant name..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                  onChange={(e) => handleFilterChange('search', e.target.value)}
                />
                <select
                  value={filters.dateRange}
                  onChange={(e) => handleFilterChange('dateRange', e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
                >
                  <option value="today">Today</option>
                  <option value="week">Last 7 Days</option>
                  <option value="month">Last 30 Days</option>
                  <option value="all">All Time</option>
                </select>
                <button
                  onClick={resetFilters}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear Filters
                </button>
              </div>
            </div>

            {/* Audit Table */}
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Timestamp
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Applicant
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Route
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Action
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                      Actor
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {dashboardData.auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="px-4 py-8 text-center text-sm text-slate-500">
                        No audit logs found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    dashboardData.auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex items-center gap-2">
                            <FaClock className="text-slate-400" size={12} />
                            <span className="text-sm text-slate-900">{formatDate(log.created_at)}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <p className="text-sm font-medium text-slate-900">{log.applicant_name}</p>
                          <p className="text-xs text-slate-500">ID: {log.applicant_id}</p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <p className="text-sm text-slate-900">
                            {log.from_state} → {log.to_state}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-slate-900 capitalize">
                              {log.action.replace(/_/g, ' ')}
                            </span>
                            {log.direction && (
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                                {log.direction}
                              </span>
                            )}
                            {log.decision && (
                              <span className={`rounded px-2 py-0.5 text-xs font-medium ${badgeClass(log.decision)}`}>
                                {log.decision}
                              </span>
                            )}
                          </div>
                          {log.review_note && (
                            <p className="mt-1 text-xs text-slate-500">{log.review_note}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-xs">
                            <FaUserShield className="text-slate-500" size={12} />
                            <span className="font-medium text-slate-700">{log.actor_name || 'System'}</span>
                            <span className="text-slate-500">({log.actor_role || 'system'})</span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {dashboardData.auditLogs.length > 0 && (
              <div className="mt-4 flex items-center justify-between">
                <p className="text-sm text-slate-600">
                  Showing {dashboardData.auditLogs.length} audit logs
                </p>
                <div className="flex gap-2">
                  <button className="rounded-lg border border-slate-300 px-3 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    Previous
                  </button>
                  <button className="rounded-lg border border-slate-300 px-3 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Support Tickets Tab */}
        {activeTab === 'tickets' && (
          <div className="super-support-tickets-section">
          <SupportTicketWorkspace tickets={dashboardData.supportTickets || []} loading={loading || refreshing} user={user} onOpenTicket={(ticket) => openModal('view-ticket', ticket)} onTicketAction={handleQuickAction} mode="tickets" />
          </div>
        )}

        {activeTab === 'escalations' && (
          <SupportTicketWorkspace tickets={dashboardData.supportTickets || []} loading={loading || refreshing} user={user} onOpenTicket={(ticket) => openModal('view-ticket', ticket)} onTicketAction={handleQuickAction} mode="escalations" />
        )}

        {/* Voice Desk Tab */}
        {activeTab === 'voice' && (
          <div className="super-support-voice-desk-section">
            <Suspense fallback={<div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading Voice Desk...</div>}>
              <SupportVoiceDesk
                tickets={dashboardData.supportTickets || []}
                onOpenTickets={() => setActiveTab('tickets')}
              />
            </Suspense>
          </div>
        )}

        {/* Voice Operations Tab */}
        {activeTab === 'voice_ops' && (
          <div className="super-support-voice-ops-section">
            <Suspense fallback={<div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading Voice Operations...</div>}>
              <VoiceOperationsPanel />
            </Suspense>
          </div>
        )}

        {/* Internal Lawyer Directory Tab */}
        {activeTab === 'lawyers' && (
          <div className="super-support-lawyers-section">
            <LawyerDirectoryPanel />
          </div>
        )}

        {/* System Alerts Tab */}
        {activeTab === 'alerts' && (
          <div className="super-support-alerts-section rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">System Alerts</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openModal('configure-alerts')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FaCog size={14} /> Configure
                </button>
                <button
                  onClick={loadDashboardData}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FaSyncAlt size={14} /> Refresh
                </button>
              </div>
            </div>

            {/* Alerts Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {dashboardData.systemAlerts.length === 0 ? (
                <div className="col-span-full rounded-lg border border-dashed border-slate-300 p-8 text-center">
                  <FaBell className="mx-auto text-slate-400" size={32} />
                  <p className="mt-2 text-sm text-slate-500">No active system alerts</p>
                  <p className="text-xs text-slate-400">System is operating normally</p>
                </div>
              ) : (
                dashboardData.systemAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`rounded-lg border p-4 ${
                      alert.severity === 'critical'
                        ? 'border-red-300 bg-red-50'
                        : alert.severity === 'warning'
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-blue-300 bg-blue-50'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          {alert.severity === 'critical' ? (
                            <FaExclamationTriangle className="text-red-600" size={16} />
                          ) : alert.severity === 'warning' ? (
                            <FaExclamationTriangle className="text-amber-600" size={16} />
                          ) : (
                            <FaBell className="text-blue-600" size={16} />
                          )}
                          <span className={`text-sm font-medium ${
                            alert.severity === 'critical'
                              ? 'text-red-800'
                              : alert.severity === 'warning'
                              ? 'text-amber-800'
                              : 'text-blue-800'
                          }`}>
                            {alert.title}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-slate-700">{alert.description}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatDate(alert.created_at)} • Source: {alert.source}
                        </p>
                      </div>
                      <button
                        onClick={() => openModal('alert-details', alert)}
                        className="text-slate-500 hover:text-slate-700"
                      >
                        <FaEye size={14} />
                      </button>
                    </div>
                    {alert.resolution && (
                      <div className="mt-3 rounded bg-white/50 p-2">
                        <p className="text-xs font-medium text-slate-700">Resolution:</p>
                        <p className="text-xs text-slate-600">{alert.resolution}</p>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Reports Tab */}
        {activeTab === 'reports' && (
          <div className="super-support-reports-section rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Reports & Analytics</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openModal('generate-report')}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700"
                >
                  <FaFileInvoice size={14} /> Generate Report
                </button>
              </div>
            </div>

            {/* Report Cards (real data) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Ticket Resolution Rate</p>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {ticketResolution.total ? `${ticketResolution.rate}%` : '—'}
                    </p>
                  </div>
                  <FaChartLine className="text-green-600" size={20} />
                </div>
                <div className="mt-3">
                  <div className="h-2 w-full rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-green-500"
                      style={{ width: ticketResolution.total ? `${Math.min(100, ticketResolution.rate)}%` : '0%' }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {ticketResolution.resolved} resolved of {ticketResolution.total} tickets
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Avg SLA Window (open tickets)</p>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {avgSlaWindow !== null ? `${avgSlaWindow}h` : '—'}
                    </p>
                  </div>
                  <FaClock className="text-blue-600" size={20} />
                </div>
                <div className="mt-3">
                  <div className="h-2 w-full rounded-full bg-slate-200">
                    <div className="h-3/4 w-full rounded-full bg-blue-500" />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">Time until SLA breach on open tickets</p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-500">User Satisfaction</p>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {satisfactionStats.loaded && satisfactionStats.count ? `${satisfactionStats.avg.toFixed(1)}/5.0` : '—'}
                    </p>
                  </div>
                  <FaRegStar className="text-amber-600" size={20} />
                </div>
                <div className="mt-3">
                  <div className="h-2 w-full rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: satisfactionStats.count ? `${Math.min(100, (satisfactionStats.avg / 5) * 100)}%` : '0%' }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Based on {satisfactionStats.count} approved reviews
                  </p>
                </div>
              </div>
            </div>

            {/* Report Types */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h4 className="text-sm font-semibold text-slate-900 mb-3">Quick Reports</h4>
                <div className="space-y-2">
                  {[
                    { name: 'Daily Migration Summary', icon: FaCalendarDay },
                    { name: 'Weekly Performance Report', icon: FaCalendarWeek },
                    { name: 'Monthly Audit Trail', icon: FaHistory },
                    { name: 'Quarterly Financial Review', icon: FaMoneyBill },
                  ].map((report, index) => (
                    <button
                      key={index}
                      onClick={() => openModal('view-report', report)}
                      className="flex w-full items-center justify-between rounded-lg                       border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-2">
                        <report.icon className="text-slate-500" size={14} />
                        <span>{report.name}</span>
                      </div>
                      <FaDownload className="text-slate-400" size={12} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h4 className="text-sm font-semibold text-slate-900 mb-3">Custom Reports</h4>
                <div className="space-y-3">
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-sm font-medium text-slate-900">Generate Custom Report</p>
                    <p className="text-xs text-slate-500 mt-1">Create reports with custom filters and date ranges</p>
                    <button
                      onClick={() => openModal('custom-report')}
                      className="mt-2 w-full rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700"
                    >
                      Configure Report
                    </button>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-sm font-medium text-slate-900">Schedule Reports</p>
                    <p className="text-xs text-slate-500 mt-1">Automate report generation and delivery</p>
                    <button
                      onClick={() => openModal('schedule-report')}
                      className="mt-2 w-full rounded-lg border border-primary-600 px-3 py-2 text-sm font-medium text-primary-600 hover:bg-primary-50"
                    >
                      Set Schedule
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Settings Tab */}
        {activeTab === 'settings' && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">System Settings</h3>
              <button
                onClick={loadDashboardData}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <FaSyncAlt size={14} /> Refresh
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* System Configuration (real governance policies) */}
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 p-4">
                  <h4 className="text-sm font-semibold text-slate-900 mb-3">Support Governance Policies</h4>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">SLA due-soon window</span>
                      <span className="text-sm font-medium text-slate-900">
                        {governancePolicies?.sla_due_soon_hours != null ? `${governancePolicies.sla_due_soon_hours}h` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Escalation acknowledgement</span>
                      <span className="text-sm font-medium text-slate-900">
                        {governancePolicies?.escalation_acknowledgement_hours != null ? `${governancePolicies.escalation_acknowledgement_hours}h` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Department resolution</span>
                      <span className="text-sm font-medium text-slate-900">
                        {governancePolicies?.department_resolution_hours != null ? `${governancePolicies.department_resolution_hours}h` : '—'}
                      </span>
                    </div>
                    <button
                      onClick={() => openModal('system-config')}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit Configuration
                    </button>
                  </div>
                </div>

                {/* Notification Settings (real policy toggle) */}
                <div className="rounded-lg border border-slate-200 p-4">
                  <h4 className="text-sm font-semibold text-slate-900 mb-3">Notification Settings</h4>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Super Admin SLA breach alerts</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={governancePolicies?.notify_super_admin_on_breach === true}
                        onClick={async () => {
                          const next = governancePolicies?.notify_super_admin_on_breach !== true;
                          try {
                            await api.put('/support/governance/policies', {
                              ...(governancePolicies || {}),
                              notify_super_admin_on_breach: next,
                            });
                            setGovernancePolicies((prev) => ({ ...(prev || {}), notify_super_admin_on_breach: next }));
                            toast.success('Policy updated');
                          } catch (error) {
                            toast.error(error.response?.data?.message || 'Failed to update policy');
                          }
                        }}
                        className={`relative inline-block h-6 w-10 rounded-full transition-colors ${
                          governancePolicies?.notify_super_admin_on_breach === true ? 'bg-green-500' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-white transition-transform ${
                            governancePolicies?.notify_super_admin_on_breach === true ? 'translate-x-4' : ''
                          }`}
                        />
                      </button>
                    </div>
                    <button
                      onClick={() => openModal('notification-settings')}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Configure Notifications
                    </button>
                  </div>
                </div>
              </div>

              {/* User Management & Security (real data) */}
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 p-4">
                  <h4 className="text-sm font-semibold text-slate-900 mb-3">User Management</h4>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Active admin users</span>
                      <span className="text-sm font-medium text-slate-900">{adminPool.length || '—'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Last user activity</span>
                      <span className="text-sm font-medium text-slate-900">
                        {activityLogs[0]?.created_at ? formatDate(activityLogs[0].created_at) : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Failed login attempts (24h)</span>
                      <span className="text-sm font-medium text-slate-900">—</span>
                    </div>
                    <button
                      onClick={() => openModal('user-management')}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Manage Users
                    </button>
                  </div>
                </div>

                {/* Security Settings */}
                <div className="rounded-lg border border-slate-200 p-4">
                  <h4 className="text-sm font-semibold text-slate-900 mb-3">Security Settings</h4>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Two-factor authentication</span>
                      <span className="text-sm font-medium text-slate-400">Managed per account</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">Session timeout</span>
                      <span className="text-sm font-medium text-slate-900">—</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-slate-700">IP whitelisting</span>
                      <span className="text-sm font-medium text-slate-400">Not configured</span>
                    </div>
                    <button
                      onClick={() => openModal('security-settings')}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Security Configuration
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
          
        )}

        {/* Activity Feed Tab */}
        {activeTab === 'activity' && (
          <div className="super-support-activity-section rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Activity Feed</h3>
              <button
                onClick={loadActivityLogs}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <FaSyncAlt size={14} /> Refresh
              </button>
            </div>
            {activityLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center">
                <FaHistory className="mx-auto text-slate-400" size={32} />
                <p className="mt-2 text-sm text-slate-500">No activity logs found</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[500px] overflow-y-auto">
                {activityLogs.map((log) => (
                  <div key={log.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-sm font-medium text-slate-900 capitalize">
                          {log.action.replace(/_/g, ' ')}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          by {log.user_name || 'System'} ({log.user_type})
                          {log.state && ` • ${log.state}${log.lga ? ` / ${log.lga}` : ''}`}
                        </p>
                      </div>
                      <span className="text-xs text-slate-400">{formatDate(log.created_at)}</span>
                    </div>
                    {log.metadata && (
                      <p className="mt-1 text-xs text-slate-600">{JSON.stringify(log.metadata)}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Admin Pool Tab */}
        {activeTab === 'pool' && (
          <div className="super-support-pool-section rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Admin Pool</h3>
              <button
                onClick={loadAdminPool}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <FaSyncAlt size={14} /> Refresh
              </button>
            </div>
            {adminPool.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center">
                <FaUserShield className="mx-auto text-slate-400" size={32} />
                <p className="mt-2 text-sm text-slate-500">No support admins found</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">Name</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">Role</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">Location</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">Open Tickets</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">Lead</th>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-slate-500">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {adminPool.map((admin) => (
                      <tr key={admin.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-4 py-3"><span className="text-sm font-medium text-slate-900">{admin.full_name}</span></td>
                        <td className="whitespace-nowrap px-4 py-3"><span className="text-sm text-slate-700">{admin.user_type}</span></td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="text-sm text-slate-700">{admin.state}{admin.lga ? ` / ${admin.lga}` : ''}</span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3"><span className="text-sm font-medium text-slate-900">{admin.open_tickets}</span></td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {admin.is_lead ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Lead</span>
                          ) : (
                            <span className="text-sm text-slate-400">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {!admin.is_lead && (
                            <button
                              onClick={() => promoteToLead(admin.id)}
                              className="rounded bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                            >
                              Make Lead
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {modalType === 'view-ticket' && selectedItem && (
          <TicketConversationModal
            ticket={selectedItem}
            user={user}
            socket={socket}
            onClose={closeModal}
            onTicketUpdated={handleTicketUpdated}
            onResolve={(t) => { handleQuickAction('resolve', t); closeModal(); }}
            accentColor="indigo"
          />
        )}

        {modalType === 'withdrawal-review' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white p-6 shadow-xl">
              <div className="flex shrink-0 items-start justify-between">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Withdrawal Review Tickets</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Pending commission withdrawals awaiting a decision.
                  </p>
                </div>
                <button onClick={closeModal} className="text-slate-400 hover:text-slate-600" aria-label="Close">
                  <FaTimesCircle size={20} />
                </button>
              </div>

              <div className="mt-4 flex-1 overflow-y-auto">
                {withdrawalLoading ? (
                  <div className="py-10 text-center text-sm text-slate-500">Loading withdrawals…</div>
                ) : withdrawalError ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    {withdrawalError}
                  </div>
                ) : pendingWithdrawals.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center">
                    <FaMoneyBill className="mx-auto text-slate-400" size={28} />
                    <p className="mt-2 text-sm text-slate-500">No pending withdrawals to review</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingWithdrawals.map((w) => (
                      <div key={w.id} className="rounded-lg border border-slate-200 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-slate-900">
                              {w.admin_name || w.user_name || `Admin #${w.admin_id || ''}`}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {formatCurrency(w.amount)} • {w.bank_name || 'Bank'} •{' '}
                              {formatDate(w.requested_at || w.created_at)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => openWithdrawalDecision(w, 'approve')}
                              className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-700"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => openWithdrawalDecision(w, 'reject')}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                        {withdrawalActionLoadingIds.includes(w.id) && (
                          <p className="mt-2 text-xs text-slate-500">Processing…</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {withdrawalDecision.open && withdrawalDecision.withdrawal && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">
                {withdrawalDecision.action === 'approve' ? 'Approve Withdrawal' : 'Reject Withdrawal'}
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                {formatCurrency(withdrawalDecision.withdrawal.amount)} •{' '}
                {withdrawalDecision.withdrawal.admin_name || withdrawalDecision.withdrawal.user_name || ''}
              </p>
              <textarea
                value={withdrawalDecision.note}
                onChange={(e) => setWithdrawalDecision((prev) => ({ ...prev, note: e.target.value }))}
                placeholder={withdrawalDecision.action === 'reject' ? 'Rejection reason (required)' : 'Note (optional)'}
                rows={4}
                className="input mt-4 w-full"
              />
              <div className="mt-5 flex justify-end gap-3">
                <button
                  onClick={closeWithdrawalDecision}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={submitWithdrawalDecision}
                  disabled={withdrawalActionLoadingIds.includes(withdrawalDecision.withdrawal.id)}
                  className={`rounded-lg px-4 py-2 text-sm font-medium text-white ${
                    withdrawalDecision.action === 'approve'
                      ? 'bg-green-600 hover:bg-green-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {withdrawalActionLoadingIds.includes(withdrawalDecision.withdrawal.id)
                    ? 'Processing…'
                    : 'Confirm'}
                </button>
              </div>
            </div>
          </div>
        )}

        {(modalType === 'generate-report' || modalType === 'custom-report') && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">Generate Report</h3>
              <p className="mt-1 text-xs text-slate-500">
                Export real support data as CSV with an optional date range.
              </p>

              <label className="mt-4 block text-xs font-medium text-slate-600">Report type</label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                className="input mt-1 w-full"
              >
                <option value="tickets">Support Tickets</option>
                <option value="queue">Migration Queue</option>
                <option value="audit">Audit Logs</option>
              </select>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600">Start date</label>
                  <input
                    type="date"
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                    className="input mt-1 w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">End date</label>
                  <input
                    type="date"
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                    className="input mt-1 w-full"
                  />
                </div>
              </div>

              <p className="mt-3 text-xs text-slate-500">
                {reportType === 'tickets'
                  ? dashboardData.supportTickets.length
                  : reportType === 'queue'
                    ? dashboardData.migrationQueue.length
                    : dashboardData.auditLogs.length}{' '}
                matching record(s) available
              </p>

              <div className="mt-5 flex justify-end gap-3">
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={generateReport}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"
                >
                  <FaDownload size={12} /> Generate & Download
                </button>
              </div>
            </div>
          </div>
        )}

        {modalType === 'schedule-report' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">Schedule Reports</h3>
              <p className="mt-2 text-sm text-slate-600">
                Scheduled report delivery is not available yet. You can generate and download reports
                manually from the Reports tab.
              </p>
              <div className="mt-5 flex justify-end">
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {(modalType === 'system-config' || modalType === 'notification-settings') && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">
                {modalType === 'system-config' ? 'Support Governance Policies' : 'Notification Settings'}
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {modalType === 'system-config'
                  ? 'These control SLA timing and escalation windows.'
                  : 'Real notification policy for SLA breach alerts.'}
              </p>

              {modalType === 'system-config' && (
                <div className="mt-4 space-y-3">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-600">SLA due-soon window (hours)</span>
                    <input
                      type="number"
                      min="1"
                      max="24"
                      value={policyDraft.sla_due_soon_hours ?? 2}
                      onChange={(e) => setPolicyDraft((prev) => ({ ...prev, sla_due_soon_hours: Number(e.target.value) }))}
                      className="input mt-1 w-full"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-600">Escalation acknowledgement (hours)</span>
                    <input
                      type="number"
                      min="1"
                      max="72"
                      value={policyDraft.escalation_acknowledgement_hours ?? 4}
                      onChange={(e) => setPolicyDraft((prev) => ({ ...prev, escalation_acknowledgement_hours: Number(e.target.value) }))}
                      className="input mt-1 w-full"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-600">Department resolution (hours)</span>
                    <input
                      type="number"
                      min="1"
                      max="168"
                      value={policyDraft.department_resolution_hours ?? 24}
                      onChange={(e) => setPolicyDraft((prev) => ({ ...prev, department_resolution_hours: Number(e.target.value) }))}
                      className="input mt-1 w-full"
                    />
                  </label>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between">
                <span className="text-sm text-slate-700">Notify Super Admin on SLA breach</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={policyDraft.notify_super_admin_on_breach === true}
                  onClick={() =>
                    setPolicyDraft((prev) => ({
                      ...prev,
                      notify_super_admin_on_breach: prev.notify_super_admin_on_breach !== true,
                    }))
                  }
                  className={`relative inline-block h-6 w-10 rounded-full transition-colors ${
                    policyDraft.notify_super_admin_on_breach === true ? 'bg-green-500' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-white transition-transform ${
                      policyDraft.notify_super_admin_on_breach === true ? 'translate-x-4' : ''
                    }`}
                  />
                </button>
              </div>

              <div className="mt-5 flex justify-end gap-3">
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={saveGovernancePolicies}
                  disabled={savingPolicies}
                  className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
                >
                  {savingPolicies ? 'Saving…' : 'Save Policies'}
                </button>
              </div>
            </div>
          </div>
        )}

        {modalType === 'user-management' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white p-6 shadow-xl">
              <div className="flex shrink-0 items-start justify-between">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Support Admin Pool</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {adminPool.length} support admins currently on duty.
                  </p>
                </div>
                <button onClick={closeModal} className="text-slate-400 hover:text-slate-600" aria-label="Close">
                  <FaTimesCircle size={20} />
                </button>
              </div>

              <div className="mt-4 shrink-0">
                <input
                  value={adminSearch}
                  onChange={(e) => setAdminSearch(e.target.value)}
                  placeholder="Search by name, email or state…"
                  className="input w-full"
                />
              </div>

              <div className="mt-4 flex-1 overflow-y-auto">
                {filteredAdminPool.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center">
                    <FaUserShield className="mx-auto text-slate-400" size={28} />
                    <p className="mt-2 text-sm text-slate-500">No support admins found</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredAdminPool.map((admin) => (
                      <div key={admin.id} className="rounded-lg border border-slate-200 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {admin.full_name}
                              {admin.is_lead && (
                                <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  Lead
                                </span>
                              )}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {admin.email} • {admin.user_type}
                              {admin.assigned_state ? ` • ${admin.assigned_state}` : ''}
                              {admin.assigned_city ? `, ${admin.assigned_city}` : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <span className="text-xs text-slate-500">
                              {admin.open_tickets || 0} open tickets
                            </span>
                            {!admin.is_lead && (
                              <button
                                onClick={() => {
                                  promoteToLead(admin.id);
                                  closeModal();
                                }}
                                className="rounded-lg border border-indigo-300 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                              >
                                Promote to Lead
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {modalType === 'security-settings' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">Security Settings</h3>
              <p className="mt-1 text-xs text-slate-500">Account-level security controls.</p>
              <div className="mt-4 space-y-3">
                <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                  <p className="font-medium text-slate-900">Two-factor authentication</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Managed per account — users enable it from their profile.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                  <p className="font-medium text-slate-900">Failed login lockout</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Repeated failed logins temporarily lock the account automatically. No dashboard
                    override is exposed yet.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                  <p className="font-medium text-slate-900">Session timeout</p>
                  <p className="mt-1 text-xs text-slate-500">Not configurable from this dashboard.</p>
                </div>
              </div>
              <div className="mt-5 flex justify-end">
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {modalType === 'view-report' && selectedItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">{selectedItem.name}</h3>
              <p className="mt-1 text-xs text-slate-500">
                {reportPreview.needsFetch
                  ? 'Fetched live from the payment ledger on download.'
                  : 'Generated from live dashboard data.'}
              </p>
              <div className="mt-4 rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Records in period</span>
                  <span className="font-semibold text-slate-900">
                    {reportPreview.needsFetch ? 'Live' : reportPreview.count}
                  </span>
                </div>
              </div>
              <div className="mt-5 flex justify-end gap-3">
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => downloadQuickReport(selectedItem)}
                  disabled={downloadingReport}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
                >
                  <FaDownload size={12} /> {downloadingReport ? 'Generating…' : 'Download'}
                </button>
              </div>
            </div>
          </div>
        )}

        {modalType === 'alert-details' && selectedItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">{selectedItem.title}</h3>
              <div className="mt-4 space-y-3 text-sm">
                <div>
                  <p className="text-xs font-medium text-slate-500">Severity</p>
                  <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${badgeClass(selectedItem.severity)}`}>
                    {selectedItem.severity}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Source</p>
                  <p className="mt-0.5 text-slate-900">{selectedItem.source || '—'}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Reported</p>
                  <p className="mt-0.5 text-slate-900">{formatDate(selectedItem.created_at)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Description</p>
                  <p className="mt-0.5 text-slate-900 whitespace-pre-wrap">{selectedItem.description}</p>
                </div>
                {selectedItem.resolution && (
                  <div>
                    <p className="text-xs font-medium text-slate-500">Resolution</p>
                    <p className="mt-0.5 text-slate-900">{selectedItem.resolution}</p>
                  </div>
                )}
              </div>
              <div className="mt-5 flex justify-end">
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {modalType === 'configure-alerts' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">System Alerts</h3>
              <p className="mt-1 text-xs text-slate-500">
                Alerts come from the property alert system. Current policy:
              </p>
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                  <span className="text-slate-700">Payment required for alert requests</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${alertConfig?.payment_required ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
                    {alertConfig?.payment_required ? 'On' : 'Off'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                  <span className="text-slate-700">Location required</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${alertConfig?.location_required ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
                    {alertConfig?.location_required ? 'On' : 'Off'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                  <span className="text-slate-700">Active alerts now</span>
                  <span className="text-sm font-semibold text-slate-900">
                    {dashboardData.systemAlerts.length}
                  </span>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Toggle payment requirements from the Super Admin feature flags.
              </p>
              <div className="mt-5 flex justify-end">
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {isModalOpen && modalType !== 'view-ticket' && modalType !== 'withdrawal-review' && modalType !== 'generate-report' && modalType !== 'custom-report' && modalType !== 'schedule-report' && modalType !== 'system-config' && modalType !== 'notification-settings' && modalType !== 'user-management' && modalType !== 'security-settings' && modalType !== 'view-report' && modalType !== 'alert-details' && modalType !== 'configure-alerts' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="relative w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            {modalType === 'view-details' && selectedItem && (
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Migration Request Details</h3>
                <div className="mt-4 space-y-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Applicant</p>
                    <p className="text-sm text-slate-900">{selectedItem.user_name}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Route</p>
                    <p className="text-sm text-slate-900">{selectedItem.from_state} → {selectedItem.to_state}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Reason</p>
                    <p className="text-sm text-slate-900">{selectedItem.reason}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Status</p>
                    <div className="flex gap-2 mt-1">
                      <span className={`rounded-full px-2 py-1 text-xs font-medium ${badgeClass(selectedItem.status)}`}>Final: {selectedItem.status}</span>
                      <span className={`rounded-full px-2 py-1 text-xs font-medium ${badgeClass(selectedItem.outgoing_status)}`}>Outgoing: {selectedItem.outgoing_status}</span>
                      <span className={`rounded-full px-2 py-1 text-xs font-medium ${badgeClass(selectedItem.incoming_status)}`}>Incoming: {selectedItem.incoming_status}</span>
                    </div>
                  </div>
                </div>
                <div className="mt-6 flex justify-end gap-3">
                  <button onClick={closeModal} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Close</button>
                  {selectedItem.status === 'pending' && (
                    <>
                      <button onClick={() => { handleQuickAction('approve', selectedItem); closeModal(); }} className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700">Approve</button>
                      <button onClick={() => { handleQuickAction('reject', selectedItem); closeModal(); }} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">Reject</button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Add other modal types as needed */}

            <button onClick={closeModal} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600">
              <FaTimesCircle size={20} />
            </button>
          </div>
        </div>
        )}
        </div>
      </div>
    </div>
  );
};

export default SuperSupportAdminDashboard;
