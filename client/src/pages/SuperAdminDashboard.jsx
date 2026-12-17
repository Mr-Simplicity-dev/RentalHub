import CallSoundSettings from '../components/calls/CallSoundSettings';
import PropertyProtectionEntry from '../components/common/PropertyProtectionEntry';
import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { FaEye, FaEyeSlash, FaSearch, FaStar } from "react-icons/fa";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import TwoFactorStep from "../components/common/TwoFactorStep";

const UsersTab = React.lazy(() => import("../components/admin/UsersTab"));
const VerificationsTab = React.lazy(() => import("../components/admin/VerificationsTab"));
const PropertiesTab = React.lazy(() => import("../components/admin/PropertiesTab"));
const AnalyticsTab = React.lazy(() => import("../components/admin/AnalyticsTab"));
const DiasporaAdminPanel = React.lazy(() => import("../components/admin/DiasporaAdminPanel"));
const SurveyAdminPanel = React.lazy(() => import("../components/admin/SurveyAdminPanel"));
const ReportsTab = React.lazy(() => import("../components/admin/ReportsTab"));
const LogsTab = React.lazy(() => import("../components/admin/LogsTab"));
const BroadcastTab = React.lazy(() => import("../components/admin/BroadcastTab"));
const AdSpacesTab = React.lazy(() => import("../components/admin/AdSpacesTab"));
const EmailMarketingTab = React.lazy(() => import("../components/admin/EmailMarketingTab"));
const SmsMarketingTab = React.lazy(() => import("../components/admin/SmsMarketingTab"));
const WhatsappMarketingTab = React.lazy(() => import("../components/admin/WhatsappMarketingTab"));
const PlatformRatingsTab = React.lazy(() => import("../components/admin/PlatformRatingsTab"));
const FlagsTab = React.lazy(() => import("../components/admin/FlagsTab"));
const FraudTab = React.lazy(() => import("../components/admin/FraudTab"));
const PricingRulesTab = React.lazy(() => import("../components/admin/PricingRulesTab"));
const RentCalculatorFeesAdmin = React.lazy(() => import("../components/admin/RentCalculatorFeesAdmin"));
const RentSavingsSetupFees = React.lazy(() => import("../components/admin/RentSavingsSetupFees"));
const RentSavingsWithdrawals = React.lazy(() => import("../components/admin/RentSavingsWithdrawals"));
const RegistrationAccessRulesTab = React.lazy(() => import("../components/admin/RegistrationAccessRulesTab"));
import PaginationControls from "../components/admin/PaginationControls";
import ModerationOverview from "../components/admin/ModerationOverview";
import LiveModerationQueue from "../components/admin/LiveModerationQueue";
import AdminNotifications from "../components/admin/AdminNotifications";
const AdminManagementTab = React.lazy(() => import("../components/admin/AdminManagementTab"));
const CredentialRevalidationAdminPanel = React.lazy(() => import("../components/admin/CredentialRevalidationAdminPanel"));
const LawyerInvitesManager = React.lazy(() => import("../components/admin/LawyerInvitesManager"));
const PlatformLawyersTab = React.lazy(() => import("../components/admin/PlatformLawyersTab"));
const PlatformAgentsTab = React.lazy(() => import("../components/admin/PlatformAgentsTab"));
const LawyerActivityMonitor = React.lazy(() => import("../components/admin/LawyerActivityMonitor"));
import InputDialog from "../components/common/InputDialog";
const PropertyRequestWorkflowPanel = React.lazy(() => import("../components/admin/PropertyRequestWorkflowPanel"));
const TenancyWorkflowPanel = React.lazy(() => import("../components/admin/TenancyWorkflowPanel"));
const RecruitmentAdminTab = React.lazy(() => import("../components/admin/RecruitmentAdminTab"));
const AdminMonitorTab = React.lazy(() => import("../components/admin/AdminMonitorTab"));
const SecurityDevicesTab = React.lazy(() => import("../components/admin/SecurityDevicesTab"));
const CommissionConfigTab = React.lazy(() => import("../components/admin/CommissionConfigTab"));
const AppealsTab = React.lazy(() => import("../components/admin/AppealsTab"));
const VoiceSupportOverview = React.lazy(() => import("../components/admin/VoiceSupportOverview"));
const BankAccountsTab = React.lazy(() => import("../components/admin/BankAccountsTab"));
const BankTransfersTab = React.lazy(() => import("../components/admin/BankTransfersTab"));
const VirtualAccountsTab = React.lazy(() => import("../components/admin/VirtualAccountsTab"));
const TransportationFleetTracker = React.lazy(() => import("../components/admin/TransportationFleetTracker"));
const StaffIdentityManagementTab = React.lazy(() => import("../components/admin/StaffIdentityManagementTab"));

const tabs = [
  "call_settings",
  "overview",
  "users",
  "verifications",
  "staff_identity",
  "lawyer_invites",
  "platform_lawyers",
  "platform_agents",
  "lawyer_activity",
  "properties",
  "property_requests",
  "analytics",
  "reports",
  "logs",
  "broadcast",
  "ad_spaces",
  "email_marketing",
  "sms_marketing",
  "whatsapp_marketing",
  "platform_ratings",
  "recruitment",
  "pricing",
  "registration_access",
  "flags",
  "fraud",
  "admin",
  "admin_monitor",
  "security_devices",
  "pending_approvals",
  "commission_config",
  "appeals",
  "diaspora",
  "survey",
  "calculator_fees",
  "rent_savings_fees",
  "rent_savings_withdrawals",
  "bank_accounts",
  "bank_transfers",
  "virtual_accounts",
  "transportation_tracking",
];

const tabLabels = {
  call_settings: 'Call Settings',
  overview: "Overview",
  users: "Users",
  verifications: "Verifications",
  staff_identity: "Staff Identity Management",
  lawyer_invites: "Lawyer Invites",
  platform_lawyers: "Platform Lawyers",
  platform_agents: "Platform Agents",
  lawyer_activity: "Lawyer Activity",
  properties: "Properties",
  property_requests: "Property Requests",
  analytics: "Analytics",
  reports: "Reports",
  logs: "Logs",
  broadcast: "Broadcast",
  ad_spaces: "Ad Spaces",
  email_marketing: "Email Marketing",
  sms_marketing: "SMS Marketing",
  whatsapp_marketing: "WhatsApp Marketing",
  platform_ratings: "Service Ratings",
  recruitment: "Recruitment",
  pricing: "Pricing",
  registration_access: "Registration Access",
  flags: "Flags",
  fraud: "Fraud",
  admin: "Admin Accounts",
  admin_monitor: "Admin Monitor",
  security_devices: "Security Devices",
  pending_approvals: "Pending Approvals",
  commission_config: "Commission Config",
  appeals: "Appeals",
  diaspora: "Diaspora",
  survey: "Survey & Analysis",
  calculator_fees: "Calculator Fees",
  rent_savings_fees: "Rent Savings Fees",
  rent_savings_withdrawals: "Rent Savings Withdrawals",
  bank_accounts: "Bank Accounts",
  bank_transfers: "Manual Payments",
  virtual_accounts: "Automatic Transfers",
  transportation_tracking: "National Transportation Fleet",
};

const shortcutCategories = [
  {
    key: "management",
    label: "Platform Management",
    color: "indigo",
    items: [
      { name: 'call_settings', label: 'Call Settings', detail: 'Incoming ringtones, optional greeting and caller sound' },
      { name: "overview", label: "Overview", detail: "Platform summary and key metrics" },
      { name: "users", label: "Users", detail: "Manage platform users, roles, and bans" },
      { name: "verifications", label: "Verifications", detail: "Review identity and document verifications" },
      { name: "staff_identity", label: "Staff Identity Management", detail: "Manage verified staff IDs, permissions, live history and impersonation reports" },
      { name: "properties", label: "Properties", detail: "Browse and manage property listings" },
      { name: "property_requests", label: "Property Requests", detail: "Review listing requests from landlords and agents" },
      { name: "pricing", label: "Pricing", detail: "Configure platform pricing rules and fees" },
      { name: "calculator_fees", label: "Calculator Fees", detail: "Set rent calculator agent/legal/caution fee rates" },
      { name: "rent_savings_fees", label: "Rent Savings Fees", detail: "Set location-based rent-savings activation fees" },
      { name: "rent_savings_withdrawals", label: "Rent Savings Withdrawals", detail: "Approve or reject early rent-savings withdrawal requests" },
      { name: "registration_access", label: "Registration Access", detail: "Control registration by state and LGA" },
      { name: "transportation_tracking", label: "National Fleet Radar", detail: "Real-time national vehicle tracking radar across all 6 geopolitical zones" },
    ],
  },
  {
    key: "marketing",
    label: "Marketing & Content",
    color: "emerald",
    items: [
      { name: "broadcast", label: "Broadcast", detail: "Send platform-wide email and SMS broadcasts" },
      { name: "ad_spaces", label: "Ad Spaces", detail: "Manage advert placements and visibility" },
      { name: "email_marketing", label: "Email Marketing", detail: "Create email campaigns and manage subscribers" },
      { name: "sms_marketing", label: "SMS Marketing", detail: "Create SMS campaigns and manage phone subscribers" },
      { name: "whatsapp_marketing", label: "WhatsApp Marketing", detail: "Send approved template and free-text WhatsApp campaigns to users" },
      { name: "platform_ratings", label: "Service Ratings", detail: "Moderate ratings, reviews, and location rules" },
    ],
  },
  {
    key: "trust",
    label: "Trust & Safety",
    color: "rose",
    items: [
      { name: "flags", label: "Flags", detail: "Toggle platform-wide operational controls" },
      { name: "fraud", label: "Fraud", detail: "Monitor and investigate fraud reports" },
      { name: "lawyer_invites", label: "Lawyer Invites", detail: "Send and manage lawyer invitation tokens" },
      { name: "platform_lawyers", label: "Platform Lawyers", detail: "View and manage registered lawyers" },
      { name: "platform_agents", label: "Platform Agents", detail: "View and manage registered agents" },
      { name: "lawyer_activity", label: "Lawyer Activity", detail: "Monitor lawyer platform activity" },
      { name: "security_devices", label: "Security Devices", detail: "Review IP addresses, browser sessions, app devices and shared-device fingerprints" },
    ],
  },
  {
    key: "system",
    label: "Data & System",
    color: "amber",
    items: [
      { name: "analytics", label: "Analytics", detail: "Platform analytics and usage insights" },
      { name: "reports", label: "Reports", detail: "Generate and download platform reports" },
      { name: "logs", label: "Logs", detail: "System activity and audit logs" },
      { name: "recruitment", label: "Recruitment", detail: "Career module, cycles, applicants, and interviews" },
      { name: "admin", label: "Admin Accounts", detail: "View and manage admin accounts" },
      { name: "admin_monitor", label: "Admin Monitor", detail: "Monitor admin activity and performance" },
      { name: "pending_approvals", label: "Pending Approvals", detail: "Review pending admin account approvals" },
      { name: "commission_config", label: "Commission Config", detail: "Manage commission rates and fee distribution" },
      { name: "bank_transfers", label: "Manual Payments", detail: "Approve or reject bank-transfer payments and view the captured proof" },
      { name: "virtual_accounts", label: "Automatic Transfers", detail: "Audit dedicated and one-time accounts confirmed automatically by the banking partner" },
      { name: "bank_accounts", label: "Bank Accounts", detail: "Add the accounts users transfer registration fees and wallet top-ups into" },
    ],
  },
  {
    key: "research",
    label: "Research & Governance",
    color: "violet",
    items: [
      { name: "survey", label: "Survey & Analysis", detail: "Onboarding questionnaires, analysis and location rules" },
      { name: "diaspora", label: "Diaspora", detail: "Review diaspora registrations and FX pricing" },
      { name: "appeals", label: "Appeals", detail: "Review and resolve platform appeals" },
    ],
  },
];

const TOUR_SECTION_CLASSES = {
  management: 'super-admin-management-section',
  marketing: 'super-admin-marketing-section',
  trust: 'super-admin-trust-section',
  system: 'super-admin-system-section',
};

const PAGE_LIMITS = {
  users: 10,
  properties: 10,
  reports: 10,
  logs: 12,
  fraud: 10,
  verifications: 20,
};

const getTotalPages = (count, pageSize) =>
  Math.max(Math.ceil((count || 0) / pageSize), 1);

const getPageSlice = (items, page, pageSize) => {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
};

const getPageSummary = (page, pageSize, total) => {
  if (!total) return "Showing 0 of 0";
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  return `Showing ${start}-${end} of ${total}`;
};

const formatCurrency = (value) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 0,
  }).format(Number(value || 0));

const getRequestErrorMessage = (error, fallback) => {
  const data = error?.response?.data;
  if (data?.message) return data.message;
  if (error?.response?.status === 404) {
    return "Commission password endpoint was not found. Restart the backend and try again.";
  }
  if (typeof data === "string" && data.trim()) {
    return data.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  }
  return error?.message || fallback;
};

function SuperAdminDashboardContent() {

  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const hasInitializedDashboard = useRef(false);
  const skipUrlSyncRef = useRef(false);

  const [tab, setTab] = useState(() => {
    const requestedTab = searchParams.get("tab");
    return tabs.includes(requestedTab) ? requestedTab : "overview";
  });
  const [loading, setLoading] = useState(false);

  const [users, setUsers] = useState([]);
  const [properties, setProperties] = useState([]);
  const [logs, setLogs] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [reports, setReports] = useState([]);
  const [broadcasts, setBroadcasts] = useState([]);
  const [flags, setFlags] = useState([]);
  const [fraud, setFraud] = useState([]);
  const [verifications, setVerifications] = useState([]);

  const [selectedUsers, setSelectedUsers] = useState([]);
  const [selectedProps, setSelectedProps] = useState([]);
  const [userLookup, setUserLookup] = useState("");
  const [usersPage, setUsersPage] = useState(1);
  const [propertiesPage, setPropertiesPage] = useState(1);
  const [propertiesTotal, setPropertiesTotal] = useState(0);
  const [reportsPage, setReportsPage] = useState(1);
  const [logsPage, setLogsPage] = useState(1);
  const [fraudPage, setFraudPage] = useState(1);
  
  const [verificationPage, setVerificationPage] = useState(1);

  const [verificationSearch, setVerificationSearch] = useState("");
  const [verificationStatus, setVerificationStatus] = useState("all");
  const [verificationUserType, setVerificationUserType] = useState("all");
  const [verificationPagination, setVerificationPagination] = useState({
    total: 0,
    pages: 1,
    page: 1,
  });

  const [adminPerformance, setAdminPerformance] = useState([]);

  const [broadcastForm, setBroadcastForm] = useState({
    title: "",
    message: "",
    target_role: "",
  });
  const [showPersonalWithdrawDialog, setShowPersonalWithdrawDialog] = useState(false);
  const [personalWithdrawForm, setPersonalWithdrawForm] = useState({
    amount: "",
    bank_name: "",
    bank_code: "",
    account_number: "",
    account_name: "",
    password: "",
  });
  const [submittingPersonalWithdraw, setSubmittingPersonalWithdraw] = useState(false);
  const [withdrawTwoFactor, setWithdrawTwoFactor] = useState(null);
  const [withdrawAccountNameLoading, setWithdrawAccountNameLoading] = useState(false);
  const [withdrawAccountNameError, setWithdrawAccountNameError] = useState("");
  const [banks, setBanks] = useState([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [banksError, setBanksError] = useState("");
  const withdrawAccountLookupTimerRef = useRef(null);
  const [withdrawableSnapshot, setWithdrawableSnapshot] = useState({
    withdrawable_amount: 0,
    total_earned: 0,
  });
  const [isWithdrawableVisible, setIsWithdrawableVisible] = useState(false);
  const [commissionPasswordStatus, setCommissionPasswordStatus] = useState({
    has_commission_password: false,
    loading: true,
  });
  const [commissionPasswordDialogMode, setCommissionPasswordDialogMode] = useState(null);
  const [commissionPasswordInput, setCommissionPasswordInput] = useState({});
  const [savingCommissionPassword, setSavingCommissionPassword] = useState(false);

        const guardedLoad = useCallback(async (fn, msg) => {
        try {
          setLoading(true);
          await fn();
        } catch (e) {
          console.error(e);
          toast.error(msg);
        } finally {
          setLoading(false);
        }
      }, [setLoading]);

    const loadUsers = useCallback(async (search = "") => {
    const res = await api.get("/super/users", { params: { search } });
    setUsers(res.data.users || []);
    setUsersPage(1);
    setSelectedUsers([]);
  }, []);

  const loadProperties = useCallback(async (page = 1) => {
    const res = await api.get("/super/properties", {
      params: { page, limit: PAGE_LIMITS.properties },
    });
    setProperties(res.data.properties || []);
    setPropertiesTotal(res.data.total || 0);
    setPropertiesPage(page);
    setSelectedProps([]);
  }, []);

  const loadLogs = useCallback(async () => {
    const res = await api.get("/super/logs");
    setLogs(res.data.logs || []);
    setLogsPage(1);
  }, []);

  const loadAnalytics = useCallback(async () => {
    const res = await api.get("/super/analytics");
    setAnalytics(res.data.data);
  }, []);

  const loadReports = useCallback(async () => {
    const res = await api.get("/super/reports");
    setReports(res.data.reports || []);
    setReportsPage(1);
  }, []);

  const loadFraud = useCallback(async () => {
    const res = await api.get("/super/fraud");
    setFraud(res.data.flags || []);
    setFraudPage(1);
  }, []);

  const loadFlags = useCallback(async () => {
    const res = await api.get("/super/flags");
    setFlags(res.data.flags || []);
  }, []);

  const loadVerifications = useCallback(async (page = verificationPage) => {
    const requestedPage = Math.max(page, 1);

    const res = await api.get("/super/verifications", {
      params: {
        search: verificationSearch,
        status: verificationStatus,
        user_type: verificationUserType,
        page: requestedPage,
        limit: PAGE_LIMITS.verifications,
      },
    });

    const records = res.data.data || res.data.verifications || [];
    const pagination = res.data.pagination || {
      total: records.length,
      pages: 1,
      page: requestedPage,
    };

    setVerifications(records);
    setVerificationPage(pagination.page || requestedPage);
    setVerificationPagination(pagination);
  }, [
    verificationPage,
    verificationSearch,
    verificationStatus,
    verificationUserType
  ]);
  const loadAdminPerformance = useCallback(async () => {
  const res = await api.get("/super/admins/performance");
  setAdminPerformance(res.data.data || []);
}, []);

  const resetPersonalWithdrawalForm = useCallback(() => {
    setPersonalWithdrawForm({ amount: '', bank_name: '', bank_code: '', account_number: '', account_name: '', password: '' });
    setWithdrawAccountNameError('');
  }, []);

  const loadBanks = useCallback(async () => {
    try {
      setBanksLoading(true);
      setBanksError('');
      const res = await api.get('/payments/banks');
      if (res.data?.success) {
        const normalizedBanks = (res.data.data || [])
          .filter((bank) => bank?.name && bank?.code)
          .sort((a, b) => String(a.name).localeCompare(String(b.name)));
        setBanks(normalizedBanks);
        return;
      }
      throw new Error('Bank list is unavailable right now.');
    } catch (error) {
      const message = error?.response?.data?.message || 'Failed to load bank list. Check your connection and retry.';
      setBanksError(message);
      setBanks([]);
    } finally {
      setBanksLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!showPersonalWithdrawDialog) return;
    resetPersonalWithdrawalForm();
    loadBanks();
  }, [showPersonalWithdrawDialog, loadBanks, resetPersonalWithdrawalForm]);

  useEffect(() => {
    return () => {
      if (withdrawAccountLookupTimerRef.current) {
        clearTimeout(withdrawAccountLookupTimerRef.current);
      }
    };
  }, []);

  const fetchWithdrawAccountName = useCallback(async (bankCode, accountNumber) => {
    if (!bankCode || !accountNumber || accountNumber.length !== 10) return;
    setWithdrawAccountNameLoading(true);
    setWithdrawAccountNameError('');
    try {
      const res = await api.post('/payments/verify-account', {
        bank_code: bankCode,
        account_number: accountNumber,
      });
      if (res.data?.success && res.data.data?.account_name) {
        setPersonalWithdrawForm((prev) => ({ ...prev, account_name: res.data.data.account_name }));
      } else {
        setWithdrawAccountNameError('Could not auto-resolve account name. Enter it manually.');
      }
    } catch (error) {
      setWithdrawAccountNameError(error?.response?.data?.message || 'Could not auto-resolve account name. Enter it manually.');
    } finally {
      setWithdrawAccountNameLoading(false);
    }
  }, []);

  const handlePersonalBankChange = (event) => {
    const selectedCode = event.target.value;
    const selectedBank = banks.find((bank) => bank.code === selectedCode);

    setPersonalWithdrawForm((prev) => {
      const next = {
        ...prev,
        bank_code: selectedCode,
        bank_name: selectedBank?.name || '',
        account_name: '',
      };

      if (next.account_number.length === 10 && selectedCode) {
        fetchWithdrawAccountName(selectedCode, next.account_number);
      }

      return next;
    });
    setWithdrawAccountNameError('');
  };

  const handlePersonalAccountNumberChange = (event) => {
    const value = event.target.value.replace(/\D/g, '').slice(0, 10);
    setPersonalWithdrawForm((prev) => ({ ...prev, account_number: value, account_name: '' }));
    setWithdrawAccountNameError('');

    if (withdrawAccountLookupTimerRef.current) {
      clearTimeout(withdrawAccountLookupTimerRef.current);
    }

    if (value.length === 10 && personalWithdrawForm.bank_code) {
      withdrawAccountLookupTimerRef.current = setTimeout(() => {
        fetchWithdrawAccountName(personalWithdrawForm.bank_code, value);
      }, 450);
    }
  };

  const submitPersonalWithdrawal = async () => {
    const { amount, bank_name, bank_code, account_number, account_name, password } = personalWithdrawForm;
    if (!amount || !bank_name || !bank_code || !account_number || !account_name || !password) {
      toast.error('All fields including password are required');
      return;
    }
    if (!/^\d{10}$/.test(account_number)) {
      toast.error('Account number must be 10 digits');
      return;
    }
    if (parseFloat(amount) < 1000) {
      toast.error('Minimum withdrawal is ₦1,000');
      return;
    }
    if (isWithdrawableVisible && parseFloat(amount) > Number(withdrawableSnapshot.withdrawable_amount || 0)) {
      toast.error('Requested amount exceeds your withdrawable balance');
      return;
    }
    try {
      setSubmittingPersonalWithdraw(true);
      await api.post('/super/withdraw/direct', {
        amount: parseFloat(amount),
        bank_name: String(bank_name).trim(),
        bank_code: String(bank_code || '').trim(),
        account_number: String(account_number).trim(),
        account_name: String(account_name).trim(),
        password: String(password),
      });
      toast.success('Withdrawal processed successfully');
      setShowPersonalWithdrawDialog(false);
      resetPersonalWithdrawalForm();
      await loadWithdrawableSnapshot();
    } catch (error) {
      if (error?.response?.status === 428 && error?.response?.data?.code === 'OTP_REQUIRED') {
        setWithdrawTwoFactor({
          method: error.response.data.method === 'totp' ? 'totp' : 'sms',
          form: {
            amount: parseFloat(amount),
            bank_name: String(bank_name).trim(),
            bank_code: String(bank_code || '').trim(),
            account_number: String(account_number).trim(),
            account_name: String(account_name).trim(),
            password: String(password),
          },
        });
      } else {
        toast.error(error.response?.data?.message || 'Withdrawal failed');
      }
    } finally {
      setSubmittingPersonalWithdraw(false);
    }
  };

  const verifyWithdrawTwoFactor = async (code) => {
    const current = withdrawTwoFactor;
    try {
      await api.post('/super/withdraw/direct', {
        ...current.form,
        ...(current.method === 'totp' ? { totp_code: code } : { otp: code }),
      });
      toast.success('Withdrawal processed successfully');
      setWithdrawTwoFactor(null);
      setShowPersonalWithdrawDialog(false);
      resetPersonalWithdrawalForm();
      await loadWithdrawableSnapshot();
    } catch (error) {
      throw error;
    }
  };

  const loadWithdrawableSnapshot = useCallback(async () => {
    try {
      const res = await api.get('/financial-admin/commissions/withdrawable');
      const data = res.data?.data || {};
      setWithdrawableSnapshot({
        withdrawable_amount: Number(data.withdrawable_amount || 0),
        total_earned: Number(data.total_earned || 0),
      });
    } catch (error) {
      console.error('Failed to load withdrawable snapshot:', error);
    }
  }, []);

  const loadCommissionPasswordStatus = useCallback(async () => {
    try {
      const res = await api.get('/users/commission-password/status');
      setCommissionPasswordStatus({
        has_commission_password: Boolean(res.data?.data?.has_commission_password),
        set_at: res.data?.data?.set_at || null,
        loading: false,
      });
    } catch (error) {
      console.error('Failed to load commission password status:', error);
      setCommissionPasswordStatus((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  useEffect(() => {
    loadCommissionPasswordStatus();
  }, [loadCommissionPasswordStatus]);

  const openCommissionPasswordDialog = (mode) => {
    setCommissionPasswordDialogMode(mode);
    setCommissionPasswordInput({});
  };

  const closeCommissionPasswordDialog = () => {
    setCommissionPasswordDialogMode(null);
    setCommissionPasswordInput({});
  };

  const getCommissionDialogConfig = () => {
    switch (commissionPasswordDialogMode) {
      case 'setup':
        return {
          title: 'Set Commission Password',
          message: 'Create a separate password for revealing your withdrawable earnings. Confirm with your login password.',
          confirmText: 'Set Password',
          inputs: [
            { name: 'login_password', label: 'Login Password', type: 'password', placeholder: 'Enter your login password', required: true },
            { name: 'commission_password', label: 'New Commission Password', type: 'password', placeholder: 'At least 6 characters', required: true },
            { name: 'confirm_commission_password', label: 'Confirm Commission Password', type: 'password', placeholder: 'Re-enter commission password', required: true },
          ],
        };
      case 'change':
        return {
          title: 'Change Commission Password',
          message: 'Enter your current commission password and choose a new one.',
          confirmText: 'Change Password',
          inputs: [
            { name: 'current_commission_password', label: 'Current Commission Password', type: 'password', placeholder: 'Enter current commission password', required: true },
            { name: 'new_commission_password', label: 'New Commission Password', type: 'password', placeholder: 'At least 6 characters', required: true },
            { name: 'confirm_commission_password', label: 'Confirm New Password', type: 'password', placeholder: 'Re-enter new commission password', required: true },
          ],
        };
      case 'reset':
        return {
          title: 'Reset Commission Password',
          message: 'Use your login password to reset a forgotten commission password.',
          confirmText: 'Reset Password',
          inputs: [
            { name: 'login_password', label: 'Login Password', type: 'password', placeholder: 'Enter your login password', required: true },
            { name: 'new_commission_password', label: 'New Commission Password', type: 'password', placeholder: 'At least 6 characters', required: true },
            { name: 'confirm_commission_password', label: 'Confirm New Password', type: 'password', placeholder: 'Re-enter new commission password', required: true },
          ],
        };
      case 'verify':
      default:
        return {
          title: 'Unlock Withdrawable Earnings',
          message: 'Enter your commission password to reveal your withdrawable earnings amount.',
          confirmText: 'Unlock Amount',
          inputs: [
            { name: 'commission_password', label: 'Commission Password', type: 'password', placeholder: 'Enter your commission password', required: true },
          ],
        };
    }
  };

  const submitCommissionPasswordDialog = async (inputs) => {
    const mode = commissionPasswordDialogMode;
    const commissionPassword = String(inputs.commission_password || '');
    const newCommissionPassword = String(inputs.new_commission_password || '');
    const confirmation = String(inputs.confirm_commission_password || '');

    if (mode === 'setup' && commissionPassword !== confirmation) {
      toast.error('Commission password confirmation does not match');
      return;
    }

    if (['change', 'reset'].includes(mode) && newCommissionPassword !== confirmation) {
      toast.error('New commission password confirmation does not match');
      return;
    }

    try {
      setSavingCommissionPassword(true);

      if (mode === 'setup') {
        await api.post('/users/commission-password/setup', {
          login_password: String(inputs.login_password || ''),
          commission_password: commissionPassword,
        });
        await loadCommissionPasswordStatus();
        setIsWithdrawableVisible(true);
        toast.success('Commission password set and balance unlocked');
      } else if (mode === 'change') {
        await api.put('/users/commission-password/change', {
          current_commission_password: String(inputs.current_commission_password || ''),
          new_commission_password: newCommissionPassword,
        });
        await loadCommissionPasswordStatus();
        toast.success('Commission password changed');
      } else if (mode === 'reset') {
        await api.post('/users/commission-password/reset', {
          login_password: String(inputs.login_password || ''),
          new_commission_password: newCommissionPassword,
        });
        await loadCommissionPasswordStatus();
        setIsWithdrawableVisible(true);
        toast.success('Commission password reset and balance unlocked');
      } else {
        await api.post('/users/commission-password/verify', {
          commission_password: commissionPassword,
        });
        setIsWithdrawableVisible(true);
        toast.success('Withdrawable amount unlocked');
      }

      closeCommissionPasswordDialog();
    } catch (error) {
      toast.error(getRequestErrorMessage(error, 'Commission password action failed'));
    } finally {
      setSavingCommissionPassword(false);
    }
  };
  const applyVerificationFilters = useCallback(() =>
  guardedLoad(async () => {
    setVerificationPage(1);
    await Promise.all([
      loadVerifications(1),
      loadAdminPerformance(),
    ]);
  }, "Failed loading verifications"),
[
  guardedLoad,
  loadVerifications,
  loadAdminPerformance
]);
    const handleVerificationPageChange = (page) =>
    guardedLoad(
      async () => {
        await loadVerifications(page);
      },
      "Failed loading verifications"
    );

  const loadBroadcasts = useCallback(async () => {
  const res = await api.get("/super/broadcasts");
  setBroadcasts(res.data.broadcasts || []);
}, []);

  // Quick-navigation search: catalog of every tab (labels + keywords).
  const navCatalog = useMemo(() => {
    const aliases = {
      survey: ["market research", "questionnaire", "tenant survey", "landlord survey", "location rules"],
      diaspora: ["fx", "usd", "foreign", "registration"],
      appeals: ["disputes", "review"],
      commission_config: ["commission", "fee", "rates"],
      pending_approvals: ["pending", "admin approval"],
      users: ["accounts", "bans"],
      verifications: ["identity", "nin"],
      properties: ["listings"],
      property_requests: ["listing request"],
      fraud: ["reports"],
      recruitment: ["jobs", "careers", "interviews"],
      flags: ["feature flags", "toggles"],
      registration_access: ["state", "lga", "signup"],
      ad_spaces: ["ads", "audio ad"],
      platform_ratings: ["ratings", "reviews"],
      email_marketing: ["email"],
      sms_marketing: ["sms"],
      whatsapp_marketing: ["whatsapp", "wa"],
      platform_lawyers: ["lawyer"],
      platform_agents: ["agents"],
      admin: ["staff", "accounts"],
      admin_monitor: ["activity", "performance"],
      security_devices: ["security", "devices", "sessions", "ip", "fingerprint"],
      logs: ["audit"],
      analytics: ["usage", "insights"],
      reports: ["export"],
      broadcast: ["notifications"],
      lawyer_invites: ["invites"],
      lawyer_activity: ["lawyer"],
    };
    const items = [];
    for (const cat of shortcutCategories) {
      for (const item of cat.items) {
        items.push({
          name: item.name,
          label: item.label,
          detail: item.detail,
          keywords: [...(aliases[item.name] || []), cat.label],
        });
      }
    }
    // Guarantee every registered tab is searchable even if missing from the grid.
    for (const name of tabs) {
      if (!items.some((item) => item.name === name)) {
        items.push({
          name,
          label: tabLabels[name] || name.replace(/_/g, " "),
          detail: "",
          keywords: aliases[name] || [],
        });
      }
    }
    // Route-based destinations that live outside this tab dashboard (SEO,
    // tour analytics, department oversights, support/voice boards...). The
    // search must reach everything a super admin can open.
    const routeDestinations = [
      { name: "route:conduct-management", label: "Code of Conduct management", detail: "Approve staff documents and review submissions", keywords: ["conduct", "staff", "documents", "recruitment"], path: "/admin/code-of-conduct" },
      { name: "route:property-protection", label: "Property Protection", detail: "National records, assignments, service settings and prices", keywords: ["protection", "cases", "registry", "inspections", "monitoring"], path: "/property-protection?view=operations" },
      { name: "route:background-jobs", label: "Background jobs", detail: "Scheduler health and recent results", keywords: ["jobs", "scheduler", "monitor"], path: "/admin/background-jobs" },
      { name: "route:seo", label: "SEO Dashboard", detail: "SEO settings and Google indexing", keywords: ["seo", "google", "sitemap", "indexing"], path: "/super-admin/seo" },
      { name: "route:tour-analytics", label: "Tour Analytics", detail: "Guided-tour adoption analytics", keywords: ["tour", "onboarding", "walkthrough"], path: "/super-admin/tour-analytics" },
      { name: "route:tour-music", label: "Tour Music", detail: "Approved music library for property tours", keywords: ["tour", "music", "audio", "licence", "soundtrack"], path: "/super-admin/tour-music" },
      { name: "route:transportation", label: "Transportation Oversight", detail: "Transportation bookings and admins", keywords: ["transport", "vehicle", "driver", "ride"], path: "/super-admin/transportation" },
      { name: "route:fumigation", label: "Fumigation Oversight", detail: "Fumigation and cleaning services", keywords: ["fumigation", "cleaning", "pest"], path: "/super-admin/fumigation-cleaning" },
      { name: "route:support-governance", label: "Support Governance", detail: "Support policy and configuration", keywords: ["support", "policy", "sla"], path: "/super-admin/support-governance?tab=overview" },
      { name: "route:voice-desk", label: "Voice Desk", detail: "Live support call agent console", keywords: ["voice", "call", "twilio", "agent", "desk", "consult"], path: "/admin/super-support-dashboard?tab=voice" },
      { name: "route:voice-ops", label: "Voice Ops", detail: "Call log, recordings and callback requests", keywords: ["voice", "call", "recording", "callback", "duty", "agents"], path: "/admin/super-support-dashboard?tab=voice_ops" },
    ];
    items.push(...routeDestinations);
    return items;
  }, []);

  const [navQuery, setNavQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const navResults = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    if (!q) return [];
    return navCatalog
      .filter((item) =>
        [item.label, item.detail, item.name, ...item.keywords]
          .join(" ")
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 10);
  }, [navQuery, navCatalog]);

  const pickNav = (name) => {
    const item = navCatalog.find((entry) => entry.name === name);
    setNavQuery("");
    setNavOpen(false);
    if (item?.path) {
      navigate(item.path);
    } else {
      loadTab(name);
    }
  };

  const loadTab = useCallback((name) => {
  if (!tabs.includes(name)) return;
  skipUrlSyncRef.current = true;
  setTab(name);
  setSearchParams({ tab: name }, { replace: true });

  // Scroll to content area
  setTimeout(() => {
    const el = document.getElementById('super-admin-content');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
  }, 0);

  if (name === "users") guardedLoad(loadUsers, "Failed loading users");
  if (name === "properties") guardedLoad(loadProperties, "Failed loading properties");
  if (name === "logs") guardedLoad(loadLogs, "Failed loading logs");
  if (name === "analytics") guardedLoad(loadAnalytics, "Failed loading analytics");
  if (name === "reports") guardedLoad(loadReports, "Failed loading reports");
  if (name === "fraud") guardedLoad(loadFraud, "Failed loading fraud");
  if (name === "flags") guardedLoad(loadFlags, "Failed loading flags");
  if (name === "verifications") applyVerificationFilters();
  if (name === "broadcast") guardedLoad(loadBroadcasts, "Failed loading broadcasts");

}, [
  guardedLoad,
  loadUsers,
  loadProperties,
  loadLogs,
  loadAnalytics,
  loadReports,
  loadFraud,
  loadFlags,
  applyVerificationFilters,
  loadBroadcasts,
  setSearchParams
]);

  const verifyIdentity = async (id, reviewNote = "") => {
    try {
      await api.patch(`/super/verifications/${id}/approve`, {
        review_note: String(reviewNote || "").trim(),
      });
      toast.success("Identity verified");
      await Promise.all([
        loadVerifications(verificationPage),
        loadUsers(),
        loadAdminPerformance(),
      ]);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to verify identity");
      return false;
    }
  };

  const rejectIdentity = async (id, reviewNote = "") => {
    try {
      await api.patch(`/super/verifications/${id}/reject`, {
        review_note: String(reviewNote || "").trim(),
      });
      toast.success("Identity rejected");
      await Promise.all([
        loadVerifications(verificationPage),
        loadUsers(),
        loadAdminPerformance(),
      ]);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to reject identity");
      return false;
    }
  };

  const deleteRejectedVerification = async (id, deleteReason = "") => {
    try {
      await api.delete(`/super/verifications/${id}`, {
        data: { delete_reason: String(deleteReason || "").trim() },
      });
      toast.success("Rejected verification deleted");
      await Promise.all([
        loadVerifications(verificationPage),
        loadUsers(),
        loadAdminPerformance(),
      ]);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete rejected verification");
      return false;
    }
  };

  const banUser = async (id, reason = "") => {
    try {
      await api.patch(`/super/users/${id}/ban`, {
        reason: String(reason || "").trim(),
      });
      toast.success("User banned");
      loadUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to ban user");
      throw err;
    }
  };

  const unbanUser = async (id, reason = "") => {
    try {
      await api.patch(`/super/users/${id}/unban`, {
        reason: String(reason || "").trim(),
      });
      toast.success("User unbanned");
      loadUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to unban user");
      throw err;
    }
  };

  const deleteUser = async (id, reason = "") => {
    try {
      await api.delete(`/super/users/${id}`, {
        data: { reason: String(reason || "").trim() },
      });
      toast.success("User deleted");
      loadUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete user");
      throw err;
    }
  };

  const promoteUser = async (id, reason = "") => {
    await api.patch(`/super/users/${id}/promote`, { reason: String(reason || "").trim() });
    toast.success("User promoted");
    loadUsers();
    loadAdminPerformance();
  };

  const unlistProperty = async (id, reason = "") => {
    try {
      await api.patch(`/super/properties/${id}/unlist`, {
        reason: String(reason || "").trim(),
      });
      toast.success("Property unlisted");
      loadProperties(propertiesPage);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to unlist property");
    }
  };

  const toggleFeaturedProperty = async (id, shouldFeature, reason = "") => {
    try {
      await api.patch(
        `/super/properties/${id}/${shouldFeature ? "feature" : "unfeature"}`,
        {
          reason: String(reason || "").trim(),
        }
      );
      toast.success(
        shouldFeature ? "Property featured" : "Property removed from featured"
      );
      loadProperties(propertiesPage);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update featured status");
    }
  };

  const bulkUsers = async (action, reason = "") => {
    try {
      await api.post("/super/users/bulk", {
        ids: selectedUsers,
        action,
        reason: String(reason || "").trim(),
      });
      toast.success("Bulk action completed");
      loadUsers();
      if (action === "verify" || action === "promote") {
        loadVerifications(verificationPage);
        loadAdminPerformance();
      }
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || "Bulk action failed");
      return false;
    }
  };

  const bulkProps = async (reason = "") => {
    try {
      await api.post("/super/properties/bulk", {
        ids: selectedProps,
        action: "unlist",
        reason: String(reason || "").trim(),
      });
      toast.success("Bulk unlist completed");
      loadProperties(propertiesPage);
    } catch (err) {
      toast.error(err.response?.data?.message || "Bulk unlist failed");
    }
  };

  const updateReport = async (id, status, note = "") => {
    if (status === "resolved") {
      await api.patch(`/super/reports/${id}/resolve`, {
        note: String(note || "").trim(),
      });
    } else {
      await api.patch(`/super/reports/${id}`, {
        status,
        note: String(note || "").trim(),
      });
    }
    loadReports();
  };

  const sendBroadcast = async (approvalNote = "") => {
    await api.post("/super/broadcasts", {
      ...broadcastForm,
      approval_note: String(approvalNote || "").trim(),
    });

    toast.success("Broadcast sent");

    setBroadcastForm({
      title: "",
      message: "",
      target_role: "",
    });

    loadBroadcasts();
  };

  const toggleFlag = async (key, enabled, reason = "") => {
    try {
      await api.patch(`/super/flags/${key}`, {
        enabled,
        reason: String(reason || "").trim(),
      });
      toast.success(`Flag ${enabled ? "enabled" : "disabled"}`);
      loadFlags();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update flag");
      throw err;
    }
  };

 useEffect(() => {
  if (!user) {
    hasInitializedDashboard.current = false;
    navigate("/login");
    return;
  }

  if (user.user_type !== "super_admin") {
    hasInitializedDashboard.current = false;
    navigate("/dashboard");
    return;
  }

  if (hasInitializedDashboard.current) {
    return;
  }

  hasInitializedDashboard.current = true;
  loadWithdrawableSnapshot();
  const initialTab = searchParams.get("tab");
  loadTab(tabs.includes(initialTab) ? initialTab : "overview");
}, [user, navigate, loadTab, searchParams, loadWithdrawableSnapshot]);

  useEffect(() => {
    if (!hasInitializedDashboard.current) {
      return;
    }

    if (skipUrlSyncRef.current) {
      skipUrlSyncRef.current = false;
      return;
    }

    const requestedTab = searchParams.get("tab");
    if (!tabs.includes(requestedTab)) {
      if (tab !== "overview") {
        loadTab("overview");
      }
      return;
    }

    if (requestedTab !== tab) {
      loadTab(requestedTab);
    }
  }, [searchParams, tab, loadTab]);

  const usersTotalPages = getTotalPages(users.length, PAGE_LIMITS.users);
  const pagedUsers = getPageSlice(users, usersPage, PAGE_LIMITS.users);

  const propertiesTotalPages = getTotalPages(
    propertiesTotal,
    PAGE_LIMITS.properties
  );
  const pagedProperties = properties;

  const reportsTotalPages = getTotalPages(reports.length, PAGE_LIMITS.reports);
  const pagedReports = getPageSlice(reports, reportsPage, PAGE_LIMITS.reports);

  const logsTotalPages = getTotalPages(logs.length, PAGE_LIMITS.logs);
  const pagedLogs = getPageSlice(logs, logsPage, PAGE_LIMITS.logs);

  const fraudTotalPages = getTotalPages(fraud.length, PAGE_LIMITS.fraud);
  const pagedFraud = getPageSlice(fraud, fraudPage, PAGE_LIMITS.fraud);

    return (
      <div className="mx-auto min-w-0 max-w-7xl space-y-5 px-0 py-3 sm:px-2 sm:py-5">
          {withdrawTwoFactor && (
            <TwoFactorStep
              method={withdrawTwoFactor.method}
              onVerified={verifyWithdrawTwoFactor}
              onCancel={() => setWithdrawTwoFactor(null)}
            />
          )}

          <LiveModerationQueue
          loadReports={loadReports}
          loadVerifications={loadVerifications}
          loadFraud={loadFraud}
        />

        <section aria-label="National admin quick actions" className="mb-4 rounded-3xl bg-emerald-50 p-4 text-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2"><strong>National Admin</strong><span>Nigeria</span></div>
          <div className="mt-4 grid grid-cols-4 gap-3 text-center">
            {[["Approvals","pending_approvals"],["Properties","properties"],["Users","users"],["Reports","reports"]].map(([label,value]) => (
              <button key={value} type="button" onClick={() => setTab(value)} className="min-h-11"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blue-600 font-bold text-white">{label[0]}</span><span className="mt-1 block text-xs font-semibold">{label}</span></button>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-amber-100 px-4 py-3"><span className="font-semibold">Review pending approvals and verifications</span><button type="button" onClick={() => setTab("pending_approvals")} className="min-h-11 rounded-full bg-emerald-600 px-5 font-bold text-white">GO</button></div>
          <div className="mt-4 grid grid-cols-4 gap-2 rounded-3xl bg-white p-4 text-center">
            {[["Verifications","verifications"],["Analytics","analytics"],["Broadcasts","broadcast"],["More","overview"]].map(([label,value]) => (
              <button key={value} type="button" onClick={() => setTab(value)} className="min-h-11 rounded-xl bg-slate-50 px-2 py-3 text-xs font-semibold">{label}</button>
            ))}
          </div>
        </section>
        <section className="super-admin-hero-section staff-hero">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-indigo-200">Platform Control</p>
              <h1 className="mt-2 text-2xl font-semibold md:text-3xl">National Admin Control Center</h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-200">
                Find approvals, reports, staff tools and platform settings.
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full border border-indigo-300/40 bg-indigo-400/20 px-3 py-1 font-medium">Role: Super Admin</span>
                <span className="rounded-full border border-emerald-300/40 bg-emerald-400/20 px-3 py-1 font-medium">Live Moderation Enabled</span>
              </div>
            </div>

            <div className="staff-hero-tools flex flex-wrap items-center gap-2 md:justify-end">
              <div className="w-full text-start md:text-end">
                <p className="text-[11px] uppercase tracking-[0.16em] text-indigo-200">Withdrawable Earnings</p>
                <button
                  type="button"
                  onClick={() => {
                    if (isWithdrawableVisible) {
                      setIsWithdrawableVisible(false);
                      toast.info('Withdrawable earnings locked');
                    } else {
                      openCommissionPasswordDialog(
                        commissionPasswordStatus.has_commission_password
                          ? 'verify'
                          : 'setup'
                      );
                    }
                  }}
                  className="mt-1 inline-flex items-center justify-end gap-2 text-lg font-semibold text-white hover:text-indigo-200"
                  title={isWithdrawableVisible ? 'Lock earnings' : 'Unlock earnings'}
                  aria-label={isWithdrawableVisible ? 'Lock withdrawable earnings' : 'Unlock withdrawable earnings'}
                >
                  <span>
                    {isWithdrawableVisible ? formatCurrency(withdrawableSnapshot.withdrawable_amount) : '*****'}
                  </span>
                  {isWithdrawableVisible ? (
                    <FaEyeSlash className="h-4 w-4" />
                  ) : (
                    <FaEye className="h-4 w-4" />
                  )}
                </button>
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-indigo-100 md:justify-end">
                  {commissionPasswordStatus.has_commission_password ? (
                    <>
                      <button
                        type="button"
                        className="underline hover:text-white"
                        onClick={() => openCommissionPasswordDialog('change')}
                      >
                        Change password
                      </button>
                      <span aria-hidden="true">|</span>
                      <button
                        type="button"
                        className="underline hover:text-white"
                        onClick={() => openCommissionPasswordDialog('reset')}
                      >
                        Forgot?
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="underline hover:text-white"
                      onClick={() => openCommissionPasswordDialog('setup')}
                    >
                      Set commission password
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPersonalWithdrawDialog(true)}
                className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-100"
              >
                Request Personal Withdrawal
              </button>
              <button
                type="button"
                onClick={() => loadTab('analytics')}
                className="super-admin-analytics-section staff-primary"
              >
                Open Analytics
              </button>
              <button
                type="button"
                onClick={() => loadTab('platform_ratings')}
                className="staff-outline"
              >
                <FaStar className="text-xs" />
                Service Ratings
              </button>
            </div>
          </div>
        </section>

        {/* Quick-navigation search */}
        <div className="staff-search relative"
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setNavOpen(false); }}
          onKeyDown={(event) => { if (event.key === "Escape") setNavOpen(false); }}>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 shadow-sm">
            <FaSearch className="text-slate-400" size={16} aria-hidden="true" />
            <input
              type="search"
              value={navQuery}
              onChange={(e) => {
                setNavQuery(e.target.value);
                setNavOpen(true);
              }}
              onFocus={() => setNavOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && navResults.length) {
                  e.preventDefault();
                  pickNav(navResults[0].name);
                } else if (e.key === "Escape") {
                  setNavOpen(false);
                }
              }}
              placeholder="Search sections... (e.g. survey, diaspora, users, ads)"
              aria-label="Search admin sections"
              aria-controls={navOpen && navQuery.trim() ? "admin-workspace-results" : undefined}
              className="min-h-12 min-w-0 w-full bg-transparent text-sm text-slate-800 focus:outline-none placeholder:text-slate-500"
            />
            {navQuery && (
              <button
                type="button"
                onClick={() => { setNavQuery(""); setNavOpen(false); }}
                className="text-xs font-semibold text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                Clear
              </button>
            )}
          </div>
          {navOpen && navQuery.trim() && (
            <div id="admin-workspace-results" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
              {navResults.length === 0 ? (
                <p role="status" className="px-4 py-3 text-sm text-slate-600">No sections match "{navQuery.trim()}".</p>
              ) : (
                navResults.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickNav(item.name)}
                    className="flex min-h-11 w-full flex-col items-start gap-0.5 px-4 py-2.5 text-left hover:bg-indigo-50 focus:bg-indigo-50"
                  >
                    <span className="text-sm font-semibold text-slate-800">{item.label}</span>
                    {item.detail && <span className="text-xs text-slate-500">{item.detail}</span>}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <React.Suspense fallback={<div className="p-6 text-sm">Loading…</div>}>
        {tab === "overview" && (
          <section className="super-admin-platform-section mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <VoiceSupportOverview />
          <div className="mb-4 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
                Quick Navigation
              </p>
              <h2 className="mt-0.5 text-base font-semibold text-slate-900">
                Active: {tabLabels[tab] || String(tab || '').replace(/_/g, ' ')}
              </h2>
            </div>
            <span className="hidden rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-500 sm:inline-block">
              {tabs.length} sections
            </span>
          </div>

          <PropertyProtectionEntry />
          <section className="my-4 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-label="Operations tools">
            <h3 className="mb-3 text-sm font-semibold text-slate-700">Operations tools</h3>
            <div className="flex flex-wrap gap-2">{[
              ['/admin/code-of-conduct', 'Code of Conduct management'],
              ['/admin/background-jobs', 'Background jobs'],
              ['/admin/whatsapp-support', 'WhatsApp support oversight'],
              ['/admin/support-languages', 'Support language and response review'],
            ].map(([path, label]) => <Link key={path} className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800" to={path}>{label}</Link>)}</div>
          </section>
          <div className="space-y-5">
            {shortcutCategories.map((cat) => {
              const colorMap = {
                indigo: { dot: 'bg-indigo-500', border: 'border-indigo-300', bg: 'bg-indigo-50', text: 'text-indigo-700', activeBorder: 'border-indigo-500', activeBg: 'bg-indigo-50', activeText: 'text-indigo-900', hover: 'hover:border-indigo-300 hover:bg-indigo-50' },
                emerald: { dot: 'bg-emerald-500', border: 'border-emerald-300', bg: 'bg-emerald-50', text: 'text-emerald-700', activeBorder: 'border-emerald-500', activeBg: 'bg-emerald-50', activeText: 'text-emerald-900', hover: 'hover:border-emerald-300 hover:bg-emerald-50' },
                rose: { dot: 'bg-rose-500', border: 'border-rose-300', bg: 'bg-rose-50', text: 'text-rose-700', activeBorder: 'border-rose-500', activeBg: 'bg-rose-50', activeText: 'text-rose-900', hover: 'hover:border-rose-300 hover:bg-rose-50' },
                amber: { dot: 'bg-amber-500', border: 'border-amber-300', bg: 'bg-amber-50', text: 'text-amber-700', activeBorder: 'border-amber-500', activeBg: 'bg-amber-50', activeText: 'text-amber-900', hover: 'hover:border-amber-300 hover:bg-amber-50' },
                violet: { dot: 'bg-violet-500', border: 'border-violet-300', bg: 'bg-violet-50', text: 'text-violet-700', activeBorder: 'border-violet-500', activeBg: 'bg-violet-50', activeText: 'text-violet-900', hover: 'hover:border-violet-300 hover:bg-violet-50' },
              };
              const c = colorMap[cat.color] || colorMap.indigo;
              const sectionClass = TOUR_SECTION_CLASSES[cat.key]
                || `super-admin-${cat.key}-section`;

              return (
                <div key={cat.key} className={sectionClass}>
                  <div className={`mb-3 inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 ${c.border} ${c.bg}`}>
                    <span className={`inline-block h-2 w-2 rounded-full ${c.dot}`} />
                    <span className={`text-[11px] font-bold uppercase tracking-widest ${c.text}`}>{cat.label}</span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {cat.items.map((item) => {
                      const isActive = tab === item.name;
                      return (
                        <button
                          key={item.name}
                          type="button"
                          onClick={() => loadTab(item.name)}
                          className={`group relative flex flex-col justify-center rounded-xl border-2 p-3 text-left transition-all duration-150 ${
                            isActive
                              ? `${c.activeBorder} ${c.activeBg} ${c.activeText} shadow-sm ring-1 ring-inset ${c.activeBorder.replace('border-', 'ring-')}`
                              : `border-slate-200 bg-white text-slate-700 ${c.hover}`
                          }`}
                        >
                          {isActive && (
                            <span className={`absolute right-2 top-2 h-2 w-2 rounded-full ${c.dot} ring-2 ring-white`} />
                          )}
                          <span className={`text-sm font-semibold leading-tight ${isActive ? '' : 'group-hover:' + c.text}`}>
                            {item.label}
                          </span>
                          <span className={`mt-1 block text-[11px] leading-snug ${isActive ? 'opacity-80' : 'text-slate-400 group-hover:text-slate-500'}`}>
                            {item.detail}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          </section>
        )}

      <div id="super-admin-content" className="scroll-mt-6" />

      <AdminNotifications />

      {loading && <p className="text-gray-500">Loading...</p>}

      {tab === "users" && (
        <div className="super-admin-users-section">
          <UsersTab
            userLookup={userLookup}
            setUserLookup={setUserLookup}
            searchUsers={async () => {
              try { await loadUsers(userLookup); }
              catch { toast.error("Could not search users. Please try again."); }
            }}
            users={pagedUsers}
            selectedUsers={selectedUsers}
            setSelectedUsers={setSelectedUsers}
            bulkUsers={bulkUsers}
            verifyIdentity={verifyIdentity}
            promoteUser={promoteUser}
            banUser={banUser}
            unbanUser={unbanUser}
            deleteUser={deleteUser}
            onRevalidationCreated={() => {
              guardedLoad(
                () => Promise.all([loadUsers(), loadVerifications(verificationPage)]),
                "Revalidation was created, but the dashboard could not refresh"
              );
            }}
          />
          <PaginationControls
            currentPage={usersPage}
            totalPages={usersTotalPages}
            onPageChange={setUsersPage}
            summary={getPageSummary(usersPage, PAGE_LIMITS.users, users.length)}
          />
        </div>
      )}

      {tab === "verifications" && (
        <>
          <CredentialRevalidationAdminPanel
            onReviewed={() => {
              guardedLoad(
                () => Promise.all([loadUsers(), loadVerifications(verificationPage)]),
                "Review was saved, but the dashboard could not refresh"
              );
            }}
          />
          <VerificationsTab
            verifications={verifications}
            verificationSearch={verificationSearch}
            setVerificationSearch={setVerificationSearch}
            verificationStatus={verificationStatus}
            setVerificationStatus={setVerificationStatus}
            verificationUserType={verificationUserType}
            setVerificationUserType={setVerificationUserType}
            verificationPagination={verificationPagination}
            loadVerifications={applyVerificationFilters}
            verificationPage={verificationPage}
            onVerificationPageChange={handleVerificationPageChange}
            verifyIdentity={verifyIdentity}
            rejectIdentity={rejectIdentity}
            deleteRejectedVerification={deleteRejectedVerification}
            adminPerformance={adminPerformance}
          />
        </>
      )}

      {tab === "properties" && (
        <>
          <Link className="btn btn-primary mb-4 inline-flex" to="/admin/properties?review=pending">Property Approvals</Link>
          <PropertiesTab
            properties={pagedProperties}
            selectedProps={selectedProps}
            setSelectedProps={setSelectedProps}
            bulkProps={bulkProps}
            unlistProperty={unlistProperty}
            toggleFeatured={toggleFeaturedProperty}
          />
          <PaginationControls
            currentPage={propertiesPage}
            totalPages={propertiesTotalPages}
            onPageChange={(page) => loadProperties(page)}
            summary={getPageSummary(
              propertiesPage,
              PAGE_LIMITS.properties,
              propertiesTotal
            )}
          />
        </>
      )}

      {tab === "property_requests" && (
        <div data-tour-id="super-property-requests" className="space-y-6">
          <PropertyRequestWorkflowPanel
            mode="support"
            title="National Tenant Property Requests"
          />
          <TenancyWorkflowPanel title="National Tenancy Grace and Refund Enablement" />
        </div>
      )}

      {tab === "analytics" && (
        <div className="super-admin-analytics-section">
          <AnalyticsTab analytics={analytics} />
        </div>
      )}

      {tab === "reports" && (
        <div className="super-admin-support-section">
          <ReportsTab reports={pagedReports} updateReport={updateReport} />
          <PaginationControls
            currentPage={reportsPage}
            totalPages={reportsTotalPages}
            onPageChange={setReportsPage}
            summary={getPageSummary(
              reportsPage,
              PAGE_LIMITS.reports,
              reports.length
            )}
          />
        </div>
      )}

      {tab === "security_devices" && (
        <SecurityDevicesTab />
      )}

      {tab === "logs" && (
        <>
          <LogsTab logs={pagedLogs} />
          <PaginationControls
            currentPage={logsPage}
            totalPages={logsTotalPages}
            onPageChange={setLogsPage}
            summary={getPageSummary(logsPage, PAGE_LIMITS.logs, logs.length)}
          />
        </>
      )}

      {tab === "broadcast" && (
        <BroadcastTab
          broadcastForm={broadcastForm}
          setBroadcastForm={setBroadcastForm}
          sendBroadcast={sendBroadcast}
          broadcasts={broadcasts}
        />
      )}

      {tab === "ad_spaces" && (
        <AdSpacesTab />
      )}

      {tab === "email_marketing" && (
        <EmailMarketingTab />
      )}

      {tab === "sms_marketing" && (
        <SmsMarketingTab />
      )}

      {tab === "whatsapp_marketing" && (
        <WhatsappMarketingTab />
      )}

      {tab === "platform_ratings" && (
        <PlatformRatingsTab />
      )}

      {tab === "staff_identity" && (
        <StaffIdentityManagementTab />
      )}

            {tab === "recruitment" && (
        <div className="super-admin-admins-section">
          <RecruitmentAdminTab />
        </div>
      )}

      {tab === 'call_settings' && <CallSoundSettings admin />}
      {tab === "flags" && (
        <FlagsTab flags={flags} toggleFlag={toggleFlag} />
      )}

      {tab === "pricing" && (
        <div data-tour-id="super-pricing"><PricingRulesTab /></div>
      )}

      {tab === "calculator_fees" && (
        <RentCalculatorFeesAdmin />
      )}

      {tab === "rent_savings_fees" && (
        <RentSavingsSetupFees />
      )}

      {tab === "rent_savings_withdrawals" && (
        <RentSavingsWithdrawals />
      )}

      {tab === "registration_access" && (
        <RegistrationAccessRulesTab />
      )}

      {tab === "lawyer_invites" && (
        <LawyerInvitesManager
          title="Lawyer Invites"
          description="Resend pending lawyer invitations or change the invited lawyer email."
        />
      )}

      {tab === "platform_lawyers" && <PlatformLawyersTab />}
      {tab === "platform_agents" && <PlatformAgentsTab />}

      {tab === "lawyer_activity" && <LawyerActivityMonitor />}

      {tab === "fraud" && (
        <>
          <FraudTab fraud={pagedFraud} loadFraud={loadFraud} />
          <PaginationControls
            currentPage={fraudPage}
            totalPages={fraudTotalPages}
            onPageChange={setFraudPage}
            summary={getPageSummary(fraudPage, PAGE_LIMITS.fraud, fraud.length)}
          />
        </>
      )}

      {tab === "overview" && (

          <ModerationOverview
            reports={reports}
            verifications={verifications}
            fraud={fraud}
            loadTab={loadTab}
          />

        )}

        {tab === "admin" && (
          <div data-tour-id="super-admin-accounts"><AdminManagementTab /></div>
        )}

        {tab === "admin_monitor" && (
          <AdminMonitorTab />
        )}

        {tab === "pending_approvals" && (
          <div data-tour-id="super-pending-approvals"><AdminManagementTab initialTab="pending" /></div>
        )}

        {tab === "commission_config" && (
          <CommissionConfigTab />
        )}

        {tab === "appeals" && (
          <AppealsTab />
        )}

        {tab === "diaspora" && (
          <DiasporaAdminPanel />
        )}

        {tab === "survey" && (
          <SurveyAdminPanel />
        )}

        {tab === "bank_transfers" && (
          <BankTransfersTab />
        )}

        {tab === "virtual_accounts" && (
          <VirtualAccountsTab />
        )}

        {tab === "bank_accounts" && (
          <BankAccountsTab />
        )}

        {tab === "transportation_tracking" && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 p-6 rounded-2xl text-white shadow-xl">
              <div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold uppercase tracking-wider mb-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                  Live National Radar
                </span>
                <h2 className="text-2xl font-bold">Nigeria National Transportation Fleet</h2>
                <p className="text-sm text-slate-300 mt-1 max-w-2xl">
                  Super Admin live GPS oversight across all 6 Geopolitical Zones and 36 States + FCT. Monitor in-transit moves, driver coordinates, and route exceptions in real-time.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/admin/transportation/zonal')}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm shadow-md transition flex items-center gap-2"
                >
                  6 Geopolitical Zones Portal &rarr;
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/admin/transportation')}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium text-sm border border-white/10 transition"
                >
                  Admin Operations Console
                </button>
              </div>
            </div>

            <TransportationFleetTracker
              userRole="super_admin"
              title="National Fleet Live Operations Radar (All 6 Geopolitical Zones)"
            />
          </div>
        )}

      <InputDialog
        key={commissionPasswordDialogMode || 'commission-password'}
        isOpen={Boolean(commissionPasswordDialogMode)}
        onConfirm={submitCommissionPasswordDialog}
        onCancel={closeCommissionPasswordDialog}
        title={getCommissionDialogConfig().title}
        message={getCommissionDialogConfig().message}
        type="info"
        confirmText={getCommissionDialogConfig().confirmText}
        cancelText="Cancel"
        isLoading={savingCommissionPassword}
        initialValues={commissionPasswordInput}
        inputs={getCommissionDialogConfig().inputs}
      />

      {/* Direct Withdrawal Modal — custom form with bank auto-resolve */}
      {showPersonalWithdrawDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b">
              <h2 className="text-lg font-bold text-gray-800">Personal Commission Withdrawal</h2>
              <button
                type="button"
                onClick={() => {
                  setShowPersonalWithdrawDialog(false);
                  resetPersonalWithdrawalForm();
                }}
                className="text-gray-400 hover:text-gray-600 text-xl font-bold"
              >
                &times;
              </button>
            </div>

            <div className="px-6 py-5 space-y-4">
              <div className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
                Payout destination is verified before submission. Enter bank details exactly as registered.
              </div>
              <p className="text-sm text-gray-500">
                Withdrawable balance:{' '}
                <span className="font-semibold text-gray-800">
                  {isWithdrawableVisible
                    ? formatCurrency(withdrawableSnapshot.withdrawable_amount)
                    : '*****'}
                </span>
              </p>

              {/* Amount */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Amount (NGN) *</label>
                <input
                  type="number"
                  min="1000"
                  value={personalWithdrawForm.amount}
                  onChange={(e) => setPersonalWithdrawForm((p) => ({ ...p, amount: e.target.value }))}
                  className="input w-full"
                  placeholder="Minimum ₦1,000"
                />
              </div>

              {/* Bank select */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Bank *</label>
                {banksLoading && (
                  <p className="mb-1 text-xs text-indigo-600">Loading bank list...</p>
                )}
                {banksError && (
                  <div className="mb-2 flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-700">
                    <span>{banksError}</span>
                    <button
                      type="button"
                      onClick={loadBanks}
                      className="rounded border border-amber-300 bg-white px-2 py-0.5 font-medium hover:bg-amber-100"
                    >
                      Retry
                    </button>
                  </div>
                )}
                <select
                  value={personalWithdrawForm.bank_code}
                  onChange={handlePersonalBankChange}
                  className="input w-full"
                  disabled={banksLoading || banks.length === 0}
                >
                  <option value="">Select bank</option>
                  {banks.map((b) => (
                    <option key={b.code} value={b.code}>{b.name}</option>
                  ))}
                </select>
              </div>

              {/* Account number */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Account Number *</label>
                <input
                  type="text"
                  maxLength={10}
                  value={personalWithdrawForm.account_number}
                  onChange={handlePersonalAccountNumberChange}
                  className="input w-full"
                  placeholder="10-digit account number"
                />
              </div>

              {/* Account name — auto-resolved */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Account Name *</label>
                <div className="relative">
                  <input
                    type="text"
                    value={personalWithdrawForm.account_name}
                    onChange={(e) => setPersonalWithdrawForm((p) => ({ ...p, account_name: e.target.value }))}
                    className="input w-full pr-20"
                    placeholder={withdrawAccountNameLoading ? 'Verifying…' : 'Auto-filled after bank & account number'}
                    readOnly={withdrawAccountNameLoading || (personalWithdrawForm.account_name && !withdrawAccountNameError)}
                  />
                  {withdrawAccountNameLoading && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-indigo-500 animate-pulse">
                      Verifying…
                    </span>
                  )}
                </div>
                {withdrawAccountNameError && (
                  <p className="mt-1 text-xs text-amber-600">{withdrawAccountNameError}</p>
                )}
                {personalWithdrawForm.account_name && !withdrawAccountNameLoading && (
                  <p className="mt-1 text-xs text-green-600">Account resolved: {personalWithdrawForm.account_name}</p>
                )}
              </div>

              {/* Password confirm */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Confirm Password *</label>
                <input
                  type="password"
                  value={personalWithdrawForm.password}
                  onChange={(e) => setPersonalWithdrawForm((p) => ({ ...p, password: e.target.value }))}
                  className="input w-full"
                  placeholder="Your login password"
                />
                <p className="mt-1 text-xs text-gray-500">Password required to authorize the payout.</p>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowPersonalWithdrawDialog(false);
                    resetPersonalWithdrawalForm();
                  }}
                  className="btn w-full"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submitPersonalWithdrawal}
                  disabled={
                    submittingPersonalWithdraw ||
                    withdrawAccountNameLoading ||
                    banksLoading ||
                    banks.length === 0
                  }
                  className="btn btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submittingPersonalWithdraw ? 'Processing…' : 'Withdraw Now'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

        </React.Suspense>
    </div>
  );
}

export default SuperAdminDashboardContent;