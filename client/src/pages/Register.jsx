import {rememberRegistrationEmail} from '../components/common/EmailVerificationNotice';
import { isPasswordWithinByteLimit, passwordLengthMessage, passwordPattern } from '../utils/newPasswordPolicy';
import { preparePassportDocument } from '../utils/passportDocument';
import {readRegistrationDraft,saveRegistrationDraft,clearRegistrationDraft} from '../utils/registrationDraft';
import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { toast } from 'react-toastify';
import { FaUser, FaEnvelope, FaPhone, FaLock, FaEye, FaEyeSlash, FaGift } from 'react-icons/fa';
import api from '../services/api';
import { motion, AnimatePresence } from 'framer-motion';
import FloatingContactWidget from '../components/common/FloatingContactWidget';
import WhatsAppBotWidget from '../components/common/WhatsAppBotWidget';
import TurnstileWidget from '../components/common/TurnstileWidget';
import BankTransferCheckout from '../components/BankTransferCheckout';
import RegistrationPhoneVerification from '../components/RegistrationPhoneVerification';
import VirtualAccountCheckout from '../components/VirtualAccountCheckout';
import { getStoredUtm } from '../hooks/useUtmParams';
import { useTranslation } from 'react-i18next';

const LAWYER_ACCESS_FEE = 2000; // Fee for using Amana RentalHub NG lawyers during registration
const AGENT_ACCESS_FEE = 5000; // Fee for using Amana RentalHub NG agents during registration
const TENANT_REGISTRATION_FEE = 3000;
const LANDLORD_REGISTRATION_FEE = 5000;
const DIASPORA_BASE_FEE_USD = 12.85; // Fallback until the server provides the live setting

const buildInitialRegistrationForm = (referralCode = '') => ({
  user_type: 'tenant',
  full_name: '',
  email: '',
  lawyer_email: '',
  use_rentalhub_lawyers: false,
  use_rentalhub_agents: false,
  phone: '',
  add_agent: false,
  agent_full_name: '',
  agent_email: '',
  agent_phone: '',
  password: '',
  confirm_password: '',
  is_foreigner: false,
  nin: '',
  international_passport_number: '',
  passport_document_image: '',
  nationality: '',
  state_id: '',
  lga_name: '',
  referral_code: referralCode,
});

const initialRegistrationFlags = {
  loaded: false,
  allow_registration: true,
  registration_allowed: true,
  registration_global_allowed: true,
  registration_master_enabled: true,
  registration_location_restricted: false,
  registration_access_message: null,
  nin_number: true,
  passport_number: true,
  diaspora_registration: false,
  diaspora_registration_payment: false,
  diaspora_base_fee_usd: null,
  diaspora_base_fee_ngn_estimate: null,
  tenant_registration_payment: false,
  landlord_registration_payment: false,
};

const buildInitialRegistrationPricing = (userType = 'tenant') => {
  const amount = userType === 'landlord'
    ? LANDLORD_REGISTRATION_FEE
    : TENANT_REGISTRATION_FEE;

  return {
    amount,
    base_amount: amount,
    location_required: false,
    location_complete: false,
    rule_scope: 'base',
  };
};

const formatNaira = (amount) => `₦${Number(amount || 0).toLocaleString()}`;
const formatUsd = (amount) => `$${Number(amount || 0).toFixed(2)}`;

const Register = () => {
  const { t, i18n } = useTranslation();
  const countryLabels = useMemo(() => { try { return new Intl.DisplayNames([i18n.resolvedLanguage || 'en'], { type: 'region' }); } catch { return null; } }, [i18n.resolvedLanguage]);
  const [searchParams] = useSearchParams();
  const registrationReference =
    searchParams.get('registration_ref') ||
    searchParams.get('reference') ||
    searchParams.get('trxref');
  const referralCode = (
    searchParams.get('ref') ||
    searchParams.get('referral') ||
    searchParams.get('invite') ||
    ''
  ).trim().replace(/\s+/g, '').toUpperCase();
  const restartToken = searchParams.get('restart') || '';
  const [initialDraft]=useState(()=>restartToken?null:readRegistrationDraft());
  const [formData,setFormData]=useState(()=>({...buildInitialRegistrationForm(referralCode),...(initialDraft?.form||{}),...(referralCode?{referral_code:referralCode}:{})}));
  const draftCompletedRef=useRef(false);
  const completeRegistrationDraft=()=>{draftCompletedRef.current=true;clearRegistrationDraft();};
  const [loading, setLoading] = useState(false);
  const [passportPreparing, setPassportPreparing] = useState(false);
  const [locationOptions, setLocationOptions] = useState([]);
  const [registrationFlags, setRegistrationFlags] = useState(initialRegistrationFlags);
  const [registrationPricing, setRegistrationPricing] = useState(() =>
    buildInitialRegistrationPricing('tenant')
  );
  const [locationPreviewProperties, setLocationPreviewProperties] = useState([]);
  const [locationPreviewLoading, setLocationPreviewLoading] = useState(false);
  const [locationPreviewNote, setLocationPreviewNote] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showRegistrationFeeModal, setShowRegistrationFeeModal] = useState(!registrationReference);
  const [resumePayment, setResumePayment] = useState(null);
  const [foreignIpBlocked, setForeignIpBlocked] = useState('');
  const [foreignCardAdjustment, setForeignCardAdjustment] = useState(null);
  const [showOtpStep, setShowOtpStep] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [phoneVerification, setPhoneVerification] = useState(null);
  const [legacyCodeSent, setLegacyCodeSent] = useState(false);
  const legacyInitialSend = useRef(null);
  const registrationProofs = useRef(new Map());
  const applyVerifiedRegistration = async data => {
    rememberRegistrationEmail(data);
    if (data.token && data.user) {
      completeRegistrationDraft(); await establishSession(data);
      navigate(data.user.user_type === 'tenant' ? '/tenant/dashboard' : '/dashboard');
      return;
    }
    if (data.reference && data.completion_token) registrationProofs.current.set(data.reference,data.completion_token);
    if (data.payment_method === 'bank_transfer') { setBankTransfer(data); setPaymentMethod(null); setPhoneVerification(null); return; }
    if (!data.authorization_url) throw new Error(t('register.registration_failed'));
    window.location.assign(data.authorization_url);
  };
  useEffect(() => {
    if (!showOtpStep || !registrationReference || legacyInitialSend.current === registrationReference) return;
    legacyInitialSend.current = registrationReference;
    setOtpSending(true); setLegacyCodeSent(false);
    api.post('/auth/register/payment/otp/' + registrationReference, {}, { skipAuth: true, skipAuthRefresh: true })
      .then(() => setLegacyCodeSent(true))
      .catch(error => toast.error(error.response?.data?.message || t('register.otp_send_failed')))
      .finally(() => setOtpSending(false));
  }, [showOtpStep, registrationReference, t]);
  const [otpSending, setOtpSending] = useState(false);
  const [otpCompleting, setOtpCompleting] = useState(false);
  const [premblyPending, setPremblyPending] = useState(null);
  const [turnstileToken, setTurnstileToken] = useState(null);
  const turnstileRef = useRef(null);
  const registrationFormRef = useRef(null);
  const [paymentMethod, setPaymentMethod] = useState(null);
  const [showPaymentMethodChooser, setShowPaymentMethodChooser] = useState(false);
  const [bankTransfer, setBankTransfer] = useState(null);
  const [bankTransferSubmitted, setBankTransferSubmitted] = useState(false);
  const [bankTransferStatus, setBankTransferStatus] = useState(null);
  const resetTurnstile = () => {
  setTurnstileToken(null);
  turnstileRef.current?.reset();
};
  const { register , establishSession} = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(initialDraft?.step||1);
  const [errors, setErrors] = useState({});
  const [termsAccepted, setTermsAccepted] = useState(false);

  useEffect(()=>{
    if(draftCompletedRef.current||registrationReference)return;
    saveRegistrationDraft(formData,step);
  },[formData,step,registrationReference]);

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const referralCodePattern = /^[A-Za-z0-9_-]+$/;
  const passportPattern = /^[A-Za-z0-9]{6,20}$/;

  const getPasswordStrength = (pwd) => {
    if (!pwd) return null;
    let score = 0;
    if (pwd.length >= 10) score++;
    if (pwd.length >= 12) score++;
    if (/[A-Z]/.test(pwd)) score++;
    if (/[0-9]/.test(pwd)) score++;
    if (/[^A-Za-z0-9]/.test(pwd)) score++;
    if (score <= 1) return { label: t('register.weak'),   bar: 'w-1/4',  color: 'bg-red-500',    text: 'text-red-500'    };
    if (score <= 2) return { label: t('register.fair'),   bar: 'w-2/4',  color: 'bg-orange-400', text: 'text-orange-400' };
    if (score <= 3) return { label: t('register.good'),   bar: 'w-3/4',  color: 'bg-yellow-400', text: 'text-yellow-500' };
                    return { label: t('register.strong'), bar: 'w-full', color: 'bg-green-500',  text: 'text-green-600'  };
  };

  const buildRegistrationData = () => {
    const { confirm_password, add_agent, ...registrationData } = formData;
    registrationData.lawyer_email=String(formData.lawyer_email||'').trim().toLowerCase();
    registrationData.identity_document_type = registrationData.is_foreigner
      ? (registrationFlags.passport_number ? 'passport' : undefined)
      : (registrationFlags.nin_number ? 'nin' : undefined);
    registrationData.nationality = registrationData.is_foreigner
      ? registrationData.nationality
      : 'Nigeria';

    if (registrationData.is_foreigner) {
      registrationData.nin = '';
      if (!registrationFlags.passport_number) {
        registrationData.international_passport_number = '';
        registrationData.passport_document_image = '';
      }
    } else {
      registrationData.international_passport_number = '';
      if (!registrationFlags.nin_number) {
        registrationData.nin = '';
      }
    }

    if (!registrationData.identity_document_type) {
      delete registrationData.identity_document_type;
    }

        if (registrationData.user_type !== 'landlord' || (add_agent !== true && !registrationData.use_rentalhub_agents)) {
      registrationData.agent_full_name = '';
      registrationData.agent_email = '';
      registrationData.agent_phone = '';
    }

    if (registrationData.use_rentalhub_agents) {
      registrationData.agent_full_name = '';
      registrationData.agent_email = '';
      registrationData.agent_phone = '';
    }

    const cleanReferralCode = String(registrationData.referral_code || '').trim();
    if (cleanReferralCode) {
      registrationData.referral_code = cleanReferralCode;
    } else {
      delete registrationData.referral_code;
    }

    const utm = getStoredUtm();
    if (utm) {
      registrationData.utm_source = utm.utm_source || '';
      registrationData.utm_medium = utm.utm_medium || '';
      registrationData.utm_campaign = utm.utm_campaign || '';
      registrationData.utm_term = utm.utm_term || '';
      registrationData.utm_content = utm.utm_content || '';
    }

    registrationData.passport_document_image = registrationData.is_foreigner && registrationFlags.passport_number ? registrationData.passport_document_image : '';
    return registrationData;
  };

    const requiresRegistrationPayment =
    (formData.user_type === 'tenant' && registrationFlags.tenant_registration_payment) ||
    (formData.user_type === 'landlord' && registrationFlags.landlord_registration_payment) ||
    (formData.is_foreigner && registrationFlags.diaspora_registration_payment);
    const requiresLawyerPayment = formData.use_rentalhub_lawyers;
  const requiresAgentPayment = formData.use_rentalhub_agents;
  const requiresPayment = requiresRegistrationPayment || requiresLawyerPayment || requiresAgentPayment;

  const selectedStateOption = locationOptions.find(
    (item) => String(item.id) === String(formData.state_id)
  );
  const availableLgas = selectedStateOption?.lgas || [];
    const baseAmount = registrationPricing.amount || (formData.user_type === 'tenant' ? TENANT_REGISTRATION_FEE : LANDLORD_REGISTRATION_FEE);
    const diasporaBaseFeeNgn = formData.is_foreigner
      ? (registrationFlags.diaspora_base_fee_ngn_estimate ?? baseAmount)
      : baseAmount;
    const displayedRegistrationAmount = (requiresRegistrationPayment ? (formData.is_foreigner && registrationFlags.diaspora_registration_payment ? diasporaBaseFeeNgn : baseAmount) : 0) + (requiresLawyerPayment ? LAWYER_ACCESS_FEE : 0) + (requiresAgentPayment ? AGENT_ACCESS_FEE : 0);
  const registrationLocationBrowseUrl = formData.state_id
    ? `/properties?state_id=${encodeURIComponent(formData.state_id)}${
        formData.lga_name
          ? `&lga_name=${encodeURIComponent(formData.lga_name)}`
          : ''
      }`
    : '/properties';

  useEffect(() => {
    let mounted = true;

    const loadRegistrationFlags = async () => {
      try {
        const res = await api.get('/auth/registration-flags', {
          params: {
            user_type: formData.user_type,
            state_id: formData.state_id || undefined,
            lga_name: formData.lga_name || undefined,
          },
        });
        const data = res.data?.data || {};

        if (!mounted) return;

        setRegistrationFlags({
          loaded: true,
          allow_registration: data.registration_allowed !== false,
          registration_allowed: data.registration_allowed !== false,
          registration_global_allowed: data.registration_global_allowed !== false,
          registration_master_enabled: data.registration_master_enabled !== false,
          registration_location_restricted:
            data.registration_location_restricted === true,
          registration_access_message: data.registration_access_message || null,
          nin_number: data.nin_number !== false,
          passport_number: data.passport_number !== false,
          passport_country_choices: Array.isArray(data.passport_country_choices) ? data.passport_country_choices : [],
          diaspora_registration: data.diaspora_registration === true,
          diaspora_registration_payment: data.diaspora_registration_payment === true,
          diaspora_base_fee_usd:
            Number(data.diaspora_base_fee_usd) > 0
              ? Number(data.diaspora_base_fee_usd)
              : null,
          diaspora_base_fee_ngn_estimate:
            Number(data.diaspora_base_fee_ngn_estimate) > 0
              ? Number(data.diaspora_base_fee_ngn_estimate)
              : null,
          tenant_registration_payment: data.tenant_registration_payment === true,
          landlord_registration_payment: data.landlord_registration_payment === true,
        });

        setFormData((prev) => ({
          ...prev,
          nin: data.nin_number === false ? '' : prev.nin,
          international_passport_number:
            data.passport_number === false
              ? ''
              : prev.international_passport_number,
        }));

        setRegistrationPricing(
          data.pricing || {
            amount: formData.user_type === 'tenant' ? TENANT_REGISTRATION_FEE : LANDLORD_REGISTRATION_FEE,
            base_amount: formData.user_type === 'tenant' ? TENANT_REGISTRATION_FEE : LANDLORD_REGISTRATION_FEE,
            location_required:
              data?.[`${formData.user_type}_registration_payment`] === true,
            location_complete: false,
            rule_scope: 'base',
          }
        );
      } catch (error) {
        console.error('Failed to load registration flags', error);

        if (mounted) {
          setRegistrationFlags((prev) => ({
            ...prev,
            loaded: true,
          }));

          setRegistrationPricing({
            amount: formData.user_type === 'tenant' ? TENANT_REGISTRATION_FEE : LANDLORD_REGISTRATION_FEE,
            base_amount: formData.user_type === 'tenant' ? TENANT_REGISTRATION_FEE : LANDLORD_REGISTRATION_FEE,
            location_required: false,
            location_complete: false,
            rule_scope: 'base',
          });
        }
      }
    };

    loadRegistrationFlags();

    return () => {
      mounted = false;
    };
  }, [formData.user_type, formData.state_id, formData.lga_name]);

  useEffect(() => {
    let active = true;

    const loadLocationOptions = async () => {
      try {
        const response = await api.get('/property-utils/location-options');

        if (active && response.data?.success) {
          setLocationOptions(response.data.data || []);
        }
      } catch (error) {
        console.error('Failed to load location options', error);
        if (active) {
          setLocationOptions([]);
        }
      }
    };

    loadLocationOptions();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    if (formData.user_type !== 'tenant' || !formData.state_id) {
      setLocationPreviewProperties([]);
      setLocationPreviewNote('');
      setLocationPreviewLoading(false);

      return () => {
        active = false;
      };
    }

    const loadLocationPreview = async () => {
      setLocationPreviewLoading(true);
      setLocationPreviewNote('');

      try {
        const exactParams = {
          state_id: formData.state_id,
          limit: 4,
        };

        if (formData.lga_name) {
          exactParams.lga_name = formData.lga_name;
        }

        const exactResponse = await api.get('/properties/search', {
          params: exactParams,
        });

        let nextProperties = exactResponse.data?.data || [];
        let nextNote = '';

        if (!nextProperties.length && formData.lga_name) {
          const fallbackResponse = await api.get('/properties/search', {
            params: {
              state_id: formData.state_id,
              limit: 4,
            },
          });

          nextProperties = fallbackResponse.data?.data || [];

          if (nextProperties.length) {
            nextNote = t('register.location_preview_fallback', { lga: formData.lga_name, state: selectedStateOption?.state_name || t('register.the_selected_state') });
          }
        }

        if (!active) return;

        setLocationPreviewProperties(nextProperties);
        setLocationPreviewNote(nextNote);
      } catch (error) {
        if (!active) return;

        console.error('Failed to load registration location preview', error);
        setLocationPreviewProperties([]);
        setLocationPreviewNote(t('register.location_preview_error'));
      } finally {
        if (active) {
          setLocationPreviewLoading(false);
        }
      }
    };

    loadLocationPreview();

    return () => {
      active = false;
    };
  }, [formData.user_type, formData.state_id, formData.lga_name, selectedStateOption?.state_name, t]);

  useEffect(() => {
    let active = true;

    const completeRegistration = async () => {
      if (!registrationReference) return;

      setLoading(true);

      try {
        const response = await api.post(
          `/auth/register/payment/complete/${registrationReference}`,
          { completion_token: registrationProofs.current.get(registrationReference) },
          { skipAuth: true, skipAuthRefresh: true }
        );

        if (!active) return;

        if (response.data?.success) {
          const { token, user } = response.data.data;

          registrationProofs.current.delete(registrationReference);
          completeRegistrationDraft();
          rememberRegistrationEmail(response.data.data);
          await establishSession({token,user});
          api.defaults.headers.common['Authorization'] = `Bearer ${token}`;

          toast.success(t('register.registration_success'));
          navigate(
            user?.user_type === 'tenant'
              ? '/tenant/dashboard'
              : '/dashboard'
          );
        }
      } catch (error) {
        if (!active) return;

        const serverError = error.response?.data;

        // Foreign-card adjustment: a local-rate registration paid with a card
        // issued outside Nigeria needs a second payment (black-market FX + $5).
        if (
          error.response?.status === 402 &&
          serverError?.code === 'FOREIGN_CARD_ADJUSTMENT' &&
          registrationReference
        ) {
          setForeignCardAdjustment(serverError.data || { reference: registrationReference });
          return;
        }

        // OTP gate: completion requires the code sent to the registration
        // phone, so a leaked resume link alone can never take the account.
        if (
          error.response?.status === 428 &&
          serverError?.code === 'OTP_REQUIRED' &&
          registrationReference
        ) {
          setShowOtpStep(true);
          return;
        }

        toast.error(
          serverError?.message ||
          t('register.registration_failed')
        );

        // Not completed yet: offer a resume card with a fresh checkout URL
        // so the registrant can pay again without re-entering their details.
        if (error.response?.status === 402 && registrationReference) {
          try {
            const statusRes = await api.get(
              `/auth/register/payment/status/${registrationReference}`
            );
            if (active && statusRes.data?.success) {
              setResumePayment(statusRes.data.data);
            }
          } catch (statusError) {
            if (active) setResumePayment(null);
          }
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    completeRegistration();

    return () => {
      active = false;
    };
  }, [registrationReference, t]);

  // Bank-transfer registrations are approved by a super admin, so the payer's
  // screen waits on the transfer status instead of a Paystack redirect.
  useEffect(() => {
    if (!bankTransferSubmitted || !bankTransfer?.reference) return undefined;

    let active = true;

    const checkStatus = async () => {
      try {
        const response = await api.get(
          `/bank-transfer/registration/status/${bankTransfer.reference}`,
          { skipAuth: true, skipAuthRefresh: true }
        );

        if (!active) return;

        const data = response.data?.data;
        if (!data) return;

        if (data.status === 'approved' || data.registered) {
          completeRegistrationDraft();
          setBankTransferStatus(data);
          setBankTransferSubmitted(false);
          setBankTransfer(null);
          return;
        }

        if (data.status === 'rejected') {
          setBankTransferStatus(data);
          setBankTransferSubmitted(false);
        }
      } catch (error) {
        // A transient failure must not drop the pending screen.
      }
    };

    checkStatus();
    const timer = setInterval(checkStatus, 8000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [bankTransferSubmitted, bankTransfer?.reference]);

  const handleChange = (e) => {
    const { name, value } = e.target;

    if (['nin', 'international_passport_number', 'email', 'phone'].includes(name)) {
      setPremblyPending(null);
    }
    setFormData((prev) => ({
      ...prev,
      [name]: value,
      ...(name === 'state_id' ? { lga_name: '' } : {}),
    }));
  };

  useEffect(() => {
    const attemptId = premblyPending?.attempt_id;
    if (!attemptId || premblyPending.status !== 'pending') return undefined;

    let cancelled = false;
    let timer;
    const checkStatus = async () => {
      try {
        const response = await api.get(`/prembly/attempts/${encodeURIComponent(attemptId)}`);
        const result = response.data?.data;
        if (cancelled || !result) return;

        if (result.status === 'verified') {
          setPremblyPending((previous) => ({
            ...previous,
            status: 'verified',
            message: t('register.prembly_verify_complete'),
          }));
          toast.success(t('register.prembly_verify'));
          return;
        }
        if (result.status === 'not_verified') {
          setPremblyPending((previous) => ({
            ...previous,
            status: 'not_verified',
            message: result.message || t('register.prembly_not_verified'),
          }));
          return;
        }
      } catch (error) {
        console.error('Prembly status check failed:', error.response?.data || error.message);
      }

      if (!cancelled) {
        timer = window.setTimeout(checkStatus, 15000);
      }
    };

    timer = window.setTimeout(checkStatus, 5000);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [premblyPending?.attempt_id, premblyPending?.status, t]);

  const setApplicantType = (isForeigner) => {
    setFormData((prev) => ({
      ...prev,
      is_foreigner: isForeigner,
      nin: isForeigner ? '' : prev.nin,
      international_passport_number: isForeigner ? prev.international_passport_number : '',
      nationality: isForeigner ? prev.nationality : '',
    }));

    // Show the fee modal (if dismissed) so diaspora applicants see the
    // diaspora pricing right when they select the foreigner option.
    if (isForeigner && registrationFlags.diaspora_registration) {
      setShowRegistrationFeeModal(true);
    }
  };

 const handleSubmit = async (e) => {
  e.preventDefault();

 if (!registrationFlags.registration_master_enabled) {
    toast.error(t('register.registration_disabled'));
    return;
  }

  if (!registrationFlags.registration_global_allowed) {
    toast.error(
      formData.user_type === "landlord"
        ? t('register.landlord_disabled')
        : t('register.tenant_disabled')
    );
    return;
  }

  if (!registrationFlags.registration_allowed) {
    toast.error(
      registrationFlags.registration_access_message ||
        t('register.location_blocked')
    );
    return;
  }

  if (formData.is_foreigner && !registrationFlags.diaspora_registration) {
    toast.error(t('register.disabled_diaspora'));
    return;
  }

  if (!registrationFlags.loaded) {
    toast.error(t('register.settings_loading'));
    return;
  }

  if (!turnstileToken && process.env.REACT_APP_TURNSTILE_SITE_KEY) {
    toast.error('Please complete the security check.');
    return;
  }

  if (formData.password !== formData.confirm_password) {
    toast.error(t('register.password_mismatch'));
    return;
  }

  if (!isPasswordWithinByteLimit(formData.password)) {
    toast.error(t('registrationDraft.password_length_bytes', { defaultValue: passwordLengthMessage }));
    return;
  }

  if (!passwordPattern.test(formData.password)) {
    toast.error(t('registrationDraft.password_rule'));
    return;
  }

 if (!emailPattern.test(String(formData.lawyer_email||'').trim())) {
    toast.error(t('register.lawyer_email_required'));
    return;
  }

    if (formData.user_type === 'landlord' && formData.add_agent && !formData.use_rentalhub_agents) {
      if (!String(formData.agent_full_name || '').trim()) {
        toast.error(t('register.agent_name_required'));
        return;
      }
  
      if (!emailPattern.test(String(formData.agent_email || '').trim())) {
        toast.error(t('register.agent_email_required'));
        return;
      }
  
      if (!String(formData.agent_phone || '').trim()) {
        toast.error(t('register.agent_phone_required'));
        return;
      }
  
      if (
        String(formData.agent_email || '').trim().toLowerCase() ===
        String(formData.email || '').trim().toLowerCase()
      ) {
        toast.error(t('register.agent_email_diff'));
        return;
      }
  
      if (
        String(formData.agent_phone || '').replace(/\s+/g, '') ===
        String(formData.phone || '').replace(/\s+/g, '')
      ) {
        toast.error(t('register.agent_phone_diff'));
        return;
      }
    }

  if (formData.is_foreigner && registrationFlags.passport_number && !formData.passport_document_image) { toast.error(t('register.passport_image_required')); return; }
  if (passportPreparing) return;
  if (!termsAccepted) {
    toast.error(t('register.terms_required'));
    return;
  }

  // Nigerian verification
  if (!formData.is_foreigner && registrationFlags.nin_number) {
    if (!/^\d{11}$/.test(formData.nin || "")) {
      toast.error(t('register.nin_required'));
      return;
    }
  }

  // Foreigner verification
  if (formData.is_foreigner && registrationFlags.passport_number) {
    if (!/^[A-Za-z0-9]{6,20}$/.test(formData.international_passport_number || "")) {
      toast.error(t('register.passport_required'));
      return;
    }

    if (!String(formData.nationality || "").trim()) {
      toast.error(t('register.nationality_required'));
      return;
    }
  }

    setLoading(true);

    try {
    // Build cleaned payload
    const registrationData = buildRegistrationData();

    registrationData.turnstile_token = turnstileToken;

    if (requiresPayment && !registrationData.state_id) {
      toast.error(t('register.state_required'));
      return;
    }

    if (requiresPayment && !String(registrationData.lga_name || '').trim()) {
      toast.error(t('register.lga_required'));
      return;
    }

    if (requiresPayment && !registrationPricing.location_complete) {
      toast.error(t('register.location_fee'));
      return;
    }

    // Payment-required roles must complete payment before account creation
    if (requiresPayment) {
      if (!paymentMethod) {
        setShowPaymentMethodChooser(true);
        return;
      }

      const paymentResponse = await api.post(
  '/auth/register/payment',
  { ...registrationData, payment_method: paymentMethod },
  {
    skipAuth: true,
    skipAuthRefresh: true,
  }
);

     if (
  paymentResponse.data?.code ===
  'PREMBLY_VERIFICATION_PENDING'
) {
  setPremblyPending({
    attempt_id: paymentResponse.data?.data?.attempt_id,
    status: 'pending',
    message: paymentResponse.data?.message,
  });

  resetTurnstile();
  toast.info(t('register.prembly_check'));
  return;
}

      if (paymentResponse.data?.code === 'PHONE_VERIFICATION_REQUIRED') {
        resetTurnstile();
        setPhoneVerification({ payload: { ...registrationData, payment_method: paymentMethod }, challenge: paymentResponse.data.data.phone_challenge, flow: 'paid' });
        return;
      }

      if (
        paymentResponse.data?.success &&
        paymentResponse.data?.data?.payment_method === 'bank_transfer'
      ) {
        resetTurnstile();
        setPaymentMethod(null);
        setBankTransfer({
          reference: paymentResponse.data.data.reference,
          amount: paymentResponse.data.data.amount,
          bank_accounts: paymentResponse.data.data.bank_accounts || [],
          virtual_account: paymentResponse.data.data.virtual_account || null,
        });
        return;
      }

      if (
        paymentResponse.data?.success &&
        paymentResponse.data?.data?.authorization_url
      ) {
        window.location.href = paymentResponse.data.data.authorization_url;
        return;
      }

      resetTurnstile();

toast.error(
  paymentResponse.data?.message ||
    t('register.registration_failed')
);

return;
    }

    // Roles without registration payment create the account immediately
    const response = await register(registrationData);
    if (response.code === 'PHONE_VERIFICATION_REQUIRED') {
      resetTurnstile();
      setPhoneVerification({ payload: registrationData, challenge: response.data.phone_challenge, flow: 'free' });
      return;
    }

    if (response.success) {
  rememberRegistrationEmail(response.data);
  completeRegistrationDraft();
  toast.success(t('register.registration_success'));

  const role =
    response.data?.user?.user_type ||
    registrationData.user_type;

  navigate(
    role === 'tenant'
      ? '/tenant/dashboard'
      : '/dashboard'
  );

  return;
}

if (
  response.code ===
  'PREMBLY_VERIFICATION_PENDING'
) {
  setPremblyPending({
    attempt_id: response.data?.attempt_id,
    status: 'pending',
    message: response.message,
  });

  resetTurnstile();
  toast.info(t('register.prembly_check'));
  return;
}

const firstError = response.errors?.[0];

resetTurnstile();

toast.error(
  firstError?.msg ||
    response.message ||
    t('register.registration_failed')
);

  } catch (error) {
  resetTurnstile();

  const serverError = error.response?.data;
    const firstError = serverError?.errors?.[0];

    if (serverError?.code === 'PREMBLY_VERIFICATION_PENDING') {
      setPremblyPending({
        attempt_id: serverError.data?.attempt_id,
        status: 'pending',
        message: serverError.message,
      });
      toast.info(t('register.prembly_check'));
      return;
    }

    if (serverError?.code === 'LOCAL_RATE_FOREIGN_IP') {
      setForeignIpBlocked(serverError.message || t('register.foreign_ip_blocked'));
      return;
    }

    toast.error(
      firstError?.msg ||
      serverError?.message ||
      t('register.registration_failed')
    );

    console.error(
      "Registration error response:",
      serverError || error.message
    );
  } finally {
    setLoading(false);
  }
};


useEffect(() => {
  if (!restartToken || registrationReference) {
    return;
  }

  draftCompletedRef.current=false;
  clearRegistrationDraft();
  setFormData(buildInitialRegistrationForm(referralCode));
  setRegistrationFlags(initialRegistrationFlags);
  setRegistrationPricing(buildInitialRegistrationPricing('tenant'));
  setLocationPreviewProperties([]);
  setLocationPreviewLoading(false);
  setLocationPreviewNote('');
  setShowPassword(false);
  setShowConfirmPassword(false);
  setShowRegistrationFeeModal(true);
  setStep(1);
  setErrors({});
  setTermsAccepted(false);
}, [restartToken, registrationReference, referralCode]);

const validateStep = () => {
  let newErrors = {};

  if (step === 2) {
    if (!String(formData.full_name || "").trim()) newErrors.full_name = t('register.full_name_required');
    if (!String(formData.email || "").trim()) {
      newErrors.email = t('register.email_required');
    } else if (!emailPattern.test(String(formData.email || "").trim())) {
      newErrors.email = t('register.email_invalid');
    }
    if (!String(formData.phone || "").trim()) newErrors.phone = t('register.phone_required');
    if (
      String(formData.referral_code || "").trim() &&
      !referralCodePattern.test(String(formData.referral_code || "").trim())
    ) {
      newErrors.referral_code = t('register.referral_code_invalid');
    }
    {
      if (!String(formData.lawyer_email || "").trim()) {
        newErrors.lawyer_email = t('register.lawyer_email_required');
      } else if (!emailPattern.test(String(formData.lawyer_email || "").trim())) {
        newErrors.lawyer_email = t('register.lawyer_email_invalid');
      }
    }

        if (formData.user_type === 'landlord' && formData.add_agent && !formData.use_rentalhub_agents) {
        if (!String(formData.agent_full_name || '').trim()) {
          newErrors.agent_full_name = t('register.agent_name_required');
        }
  
        if (!String(formData.agent_email || '').trim()) {
          newErrors.agent_email = t('register.agent_email_required');
        } else if (!emailPattern.test(String(formData.agent_email || '').trim())) {
          newErrors.agent_email = t('register.agent_email_invalid');
        } else if (
          String(formData.agent_email || '').trim().toLowerCase() ===
          String(formData.email || '').trim().toLowerCase()
        ) {
          newErrors.agent_email = t('register.agent_email_diff');
        }
  
        if (!String(formData.agent_phone || '').trim()) {
          newErrors.agent_phone = t('register.agent_phone_required');
        } else if (
          String(formData.agent_phone || '').replace(/\s+/g, '') ===
          String(formData.phone || '').replace(/\s+/g, '')
        ) {
          newErrors.agent_phone = t('register.agent_phone_diff');
        }
      }
  }

  if (step === 3) {
    if (!registrationFlags.loaded) {
      newErrors.verification = t('register.verification_loading');
    }

    if (!formData.is_foreigner && registrationFlags.nin_number) {
      if (!String(formData.nin || "").trim()) {
        newErrors.nin = t('register.nin_required_short');
      } else if (!/^\d{11}$/.test(formData.nin || "")) {
        newErrors.nin = t('register.nin_required');
      }
    }

    if (formData.is_foreigner && registrationFlags.passport_number) {
      if (!String(formData.international_passport_number || "").trim())
        newErrors.passport = t('register.passport_required_short');
      else if (!passportPattern.test(formData.international_passport_number || "")) {
        newErrors.passport = t('register.passport_required');
      }
      if (!String(formData.nationality || "").trim())
        newErrors.nationality = t('register.nationality_required');
    }

        if (requiresPayment) {
      if (!formData.state_id) newErrors.state = t('register.state_required_short');
      if (!String(formData.lga_name || "").trim()) newErrors.lga = t('register.lga_required_short');
      if (
        formData.state_id &&
        String(formData.lga_name || "").trim() &&
        !registrationPricing.location_complete
      ) {
        newErrors.lga = t('register.location_fee');
      }
    }
  }

  if (step === 4) {
    if (!formData.password) newErrors.password = t('register.password_required');
    if (!passwordPattern.test(formData.password))
      newErrors.password = t('registrationDraft.password_rule');
    if (!isPasswordWithinByteLimit(formData.password))
      newErrors.password = t('registrationDraft.password_length_bytes', { defaultValue: passwordLengthMessage });
    if (formData.password !== formData.confirm_password)
      newErrors.confirm = t('register.password_mismatch');
    if (!termsAccepted) newErrors.terms = t('register.terms_required');
  }

  setErrors(newErrors);
  return Object.keys(newErrors).length === 0;
};

const isStepTwoComplete =
  String(formData.full_name || "").trim() &&
  emailPattern.test(String(formData.email || "").trim()) &&
  String(formData.phone || "").trim() &&
  (
    !String(formData.referral_code || "").trim() ||
    referralCodePattern.test(String(formData.referral_code || "").trim())
  ) &&
  emailPattern.test(String(formData.lawyer_email || "").trim()) &&
  (
        formData.user_type !== 'landlord' ||
      (!formData.add_agent && !formData.use_rentalhub_agents) ||
      formData.use_rentalhub_agents ||
      (
        String(formData.agent_full_name || '').trim() &&
        emailPattern.test(String(formData.agent_email || '').trim()) &&
        String(formData.agent_phone || '').trim() &&
        String(formData.agent_email || '').trim().toLowerCase() !==
          String(formData.email || '').trim().toLowerCase() &&
        String(formData.agent_phone || '').replace(/\s+/g, '') !==
          String(formData.phone || '').replace(/\s+/g, '')
      )
  );

const isStepThreeComplete = (() => {
  if (!registrationFlags.loaded) {
    return false;
  }

  if (!formData.is_foreigner && registrationFlags.nin_number) {
    if (!/^\d{11}$/.test(formData.nin || "")) {
      return false;
    }
  }

  if (formData.is_foreigner && registrationFlags.passport_number) {
    if (!passportPattern.test(formData.international_passport_number || "")) {
      return false;
    }

    if (!String(formData.nationality || "").trim()) {
      return false;
    }
  }

    if (requiresPayment) {
    if (!formData.state_id || !String(formData.lga_name || "").trim()) {
      return false;
    }

    if (!registrationPricing.location_complete) {
      return false;
    }
  }

  return true;
})();

const isStepFourComplete =
  passwordPattern.test(String(formData.password || "")) &&
  isPasswordWithinByteLimit(formData.password) &&
  formData.password === formData.confirm_password &&
  termsAccepted;

const submitDisabled =
  loading ||
  premblyPending?.status === 'pending' ||
  !registrationFlags.loaded ||
  !registrationFlags.registration_allowed ||
  (requiresPayment && !registrationPricing.location_complete) ||
  !isStepFourComplete;

const canContinueAccountTypeStep =
  registrationFlags.registration_master_enabled &&
  registrationFlags.registration_global_allowed;


const inputClass = (field) =>
  `input ${errors[field] ? "border-red-500" : ""}`;

return (
  <div className="min-h-screen flex dark:bg-gray-900">
    {resumePayment && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="flex shrink-0 items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-primary-600">
                {t('register.modal_before')}
              </p>
              <h2 className="mt-1 text-xl font-bold text-gray-900">
                Complete Your Registration Payment
              </h2>
            </div>
            <button
              onClick={() => setResumePayment(null)}
              className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              aria-label="Close"
            >
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <p className="mt-3 text-sm text-gray-600">
            Your registration details were saved. Resume exactly where you stopped — nothing
            was charged if the previous attempt failed.
          </p>

          <div className="mt-4 space-y-2 rounded-xl bg-gray-50 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">{resumePayment.full_name || 'Account'}</span>
              <span className="font-medium text-gray-800">{resumePayment.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Registration fee</span>
              <span className="font-semibold text-gray-900">
                ₦{Number(resumePayment.amount || 0).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Reference</span>
              <span className="font-mono text-xs text-gray-700">{resumePayment.reference}</span>
            </div>
          </div>

          {resumePayment.authorization_url ? (
            <a
              href={resumePayment.authorization_url}
              className="mt-5 block w-full rounded-xl bg-primary-600 py-3 text-center text-sm font-semibold text-white hover:bg-primary-700"
            >
              Pay Now
            </a>
          ) : resumePayment.payment_method === 'bank_transfer' ? (
            <button
              type="button"
              onClick={async () => {
                let virtualAccount = null;
                try {
                  const response = await api.post(
                    '/virtual-accounts/registration',
                    { reference: resumePayment.reference },
                    { skipAuth: true, skipAuthRefresh: true }
                  );
                  virtualAccount = response.data?.data?.virtual_account || null;
                } catch (error) {
                  // Falls through to the manual transfer accounts below.
                }
                setBankTransfer({
                  reference: resumePayment.reference,
                  amount: resumePayment.amount,
                  bank_accounts: resumePayment.bank_accounts || [],
                  virtual_account: virtualAccount,
                });
                setResumePayment(null);
              }}
              className="mt-5 block w-full rounded-xl bg-teal-600 py-3 text-center text-sm font-semibold text-white hover:bg-teal-700"
            >
              Pay by bank transfer
            </button>
          ) : (
            <p className="mt-5 text-center text-sm text-amber-600">
              Payment is temporarily unavailable. Please try again in a few minutes.
            </p>
          )}

          <button
            onClick={() => setResumePayment(null)}
            className="mt-3 w-full rounded-xl py-2.5 text-center text-sm font-medium text-gray-600 hover:bg-gray-100"
          >
            Not now
          </button>
        </div>
      </div>
    )}
    {foreignIpBlocked && (
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600 text-2xl">⛔</div>
            <h2 className="text-lg font-bold text-gray-900">
              {t('register.foreign_ip_title', 'Local rate not available in your location')}
            </h2>
            <p className="mt-2 text-sm text-gray-600">{foreignIpBlocked}</p>
          </div>
          <div className="mt-5 space-y-2">
            <button
              type="button"
              onClick={() => {
                setFormData((prev) => ({ ...prev, is_foreigner: true }));
                setForeignIpBlocked('');
                setShowRegistrationFeeModal(true);
              }}
              className="block w-full rounded-xl bg-primary-600 py-3 text-center text-sm font-semibold text-white hover:bg-primary-700"
            >
              {t('register.foreign_ip_diaspora', 'Continue as a diaspora account (USD)')}
            </button>
            <button
              type="button"
              onClick={() => setForeignIpBlocked('')}
              className="block w-full rounded-xl border border-gray-300 py-3 text-center text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      </div>
    )}

    {foreignCardAdjustment && (
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-amber-600">
                {t('register.adjustment_before')}
              </p>
              <h2 className="mt-1 text-lg font-bold text-gray-900">
                {t('register.adjustment_title', 'Foreign card detected')}
              </h2>
            </div>
            <button
              onClick={() => setForeignCardAdjustment(null)}
              className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              aria-label="Close"
            >
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <p className="mt-3 text-sm text-gray-600">
            {t('register.adjustment_body', 'Your payment card is issued outside Nigeria. To complete your local-rate registration, an additional')}{' '}
            <strong>₦{Number(foreignCardAdjustment.amount || 0).toLocaleString()}</strong>{' '}
            {t('register.adjustment_body_2', '(black-market conversion + $5 processing fee) is required before your account is activated.')}
          </p>

          <button
            type="button"
            onClick={async () => {
              try {
                setLoading(true);
                const res = await api.post(
                  `/auth/register/payment/foreign-card/${registrationReference}`
                );
                if (res.data?.data?.already_paid) {
                  setForeignCardAdjustment(null);
                  window.location.reload();
                  return;
                }
                if (res.data?.data?.authorization_url) {
                  window.location.href = res.data.data.authorization_url;
                }
              } catch (payError) {
                toast.error(payError?.response?.data?.message || t('register.adjustment_failed'));
              } finally {
                setLoading(false);
              }
            }}
            className="mt-5 block w-full rounded-xl bg-amber-600 py-3 text-center text-sm font-semibold text-white hover:bg-amber-700"
          >
            {t('register.adjustment_pay', 'Pay the difference now')}
          </button>

          <button
            type="button"
            onClick={() => setForeignCardAdjustment(null)}
            className="mt-2 block w-full py-2 text-center text-sm font-medium text-gray-500 hover:text-gray-700"
          >
            {t('common.cancel')}
          </button>
        </div>
      </div>
    )}

    {phoneVerification ? <RegistrationPhoneVerification key={phoneVerification.challenge} pending={phoneVerification} onVerified={applyVerifiedRegistration} onClose={() => setPhoneVerification(null)} /> : null}
    {showOtpStep && (      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="flex shrink-0 items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-primary-600">
                {t('register.otp_before')}
              </p>
              <h2 className="mt-1 text-xl font-bold text-gray-900">
                {t('register.otp_title')}
              </h2>
            </div>
            <button
              onClick={() => setShowOtpStep(false)}
              className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              aria-label="Close"
            >
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <p className="mt-3 text-sm text-gray-600">
            {otpSending ? t('register.otp_sending') : legacyCodeSent ? t('register.otp_body') : t('register.otp_send_failed')}
          </p>

          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
            placeholder="••••••"
            className="mt-4 w-full rounded-xl border border-gray-300 px-4 py-3 text-center text-2xl font-bold tracking-[0.5em] text-gray-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
          />

          <button
            type="button"
            disabled={otpSending}
            onClick={async () => {
              if (!registrationReference) return;
              setOtpSending(true);
              try {
                await api.post(
                  `/auth/register/payment/otp/${registrationReference}`
                );
                setLegacyCodeSent(true);
                toast.success(t('register.otp_sent'));
              } catch (sendError) {
                toast.error(sendError?.response?.data?.message || t('register.otp_send_failed'));
              } finally {
                setOtpSending(false);
              }
            }}
            className="mt-3 block w-full rounded-xl py-2.5 text-center text-sm font-semibold text-primary-600 hover:bg-primary-50 disabled:opacity-50"
          >
            {otpSending
              ? t('register.otp_sending')
              : t('register.otp_resend')}
          </button>

          <button
            type="button"
            disabled={otpCompleting || otpCode.length < 6}
            onClick={async () => {
              if (!registrationReference || otpCode.length < 6) return;
              setOtpCompleting(true);
              try {
                const response = await api.post(
                  `/auth/register/payment/complete/${registrationReference}`,
                  { otp: otpCode }
                );
                if (response.data?.success) {
                  const { token, user } = response.data.data;
                  completeRegistrationDraft();
          rememberRegistrationEmail(response.data.data);
          await establishSession({token,user});
                  api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
                  toast.success(t('register.registration_success'));
                  navigate(
            user?.user_type === 'tenant'
                      ? '/tenant/dashboard'
                      : '/dashboard'
                  );
                }
              } catch (completeError) {
                const serverError = completeError.response?.data;
                if (serverError?.code === 'OTP_EXPIRED') {
                  setOtpCode('');
                }
                toast.error(
                  serverError?.message ||
                  t('register.otp_complete_failed')
                );
              } finally {
                setOtpCompleting(false);
              }
            }}
            className="mt-2 block w-full rounded-xl bg-primary-600 py-3 text-center text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50"
          >
            {otpCompleting
              ? t('register.otp_completing')
              : t('register.otp_verify_and_complete')}
          </button>
        </div>
      </div>
    )}
    {showPaymentMethodChooser && (
      <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-primary-600">Payment method</p>
              <h2 className="mt-1 text-xl font-bold text-gray-900">
                Pay {formatNaira(displayedRegistrationAmount)}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowPaymentMethodChooser(false)}
              className="rounded-full p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              aria-label="Close"
            >
              ×
            </button>
          </div>

          <p className="mt-2 text-sm text-gray-600">
            Choose how you want to pay. Your account is only created after the fee is confirmed.
          </p>

          <button
            type="button"
            onClick={() => {
              setPaymentMethod('paystack');
              setShowPaymentMethodChooser(false);
              setTimeout(() => registrationFormRef.current?.requestSubmit(), 0);
            }}
            className="mt-5 w-full rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-left hover:border-primary-400"
          >
            <span className="block text-sm font-semibold text-primary-900">Pay with Paystack</span>
            <span className="block text-xs text-primary-700">Card, bank account, USSD or Paystack transfer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPaymentMethod('bank_transfer');
              setShowPaymentMethodChooser(false);
              setTimeout(() => registrationFormRef.current?.requestSubmit(), 0);
            }}
            className="mt-3 w-full rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-left hover:border-teal-400"
          >
            <span className="block text-sm font-semibold text-teal-900">Pay by bank transfer</span>
            <span className="block text-xs text-teal-700">
              Transfer to an account in your name — confirmed automatically
            </span>
          </button>
        </div>
      </div>
    )}

    {bankTransfer && !bankTransferSubmitted && !bankTransferStatus && (
      <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 px-4 py-4">
        <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-teal-600">Bank transfer</p>
              <h2 className="mt-1 text-xl font-bold text-gray-900">Complete your registration payment</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setBankTransfer(null);
                setBankTransferSubmitted(false);
              }}
              className="rounded-full p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              aria-label="Close"
            >
              ×
            </button>
          </div>

          <div className="mt-4">
            {bankTransfer.virtual_account ? (
              <VirtualAccountCheckout
                mode="registration"
                amount={bankTransfer.amount}
                reference={bankTransfer.reference}
                account={bankTransfer.virtual_account}
                statusEndpoint={`/virtual-accounts/registration/${bankTransfer.reference}`}
                onPaid={() => {
                  completeRegistrationDraft();
                  setBankTransferStatus({
                    status: 'approved',
                    user_type: formData.user_type,
                  });
                  setBankTransfer(null);
                }}
                onRefresh={async () => {
                  try {
                    const response = await api.post(
                      '/virtual-accounts/registration',
                      { reference: bankTransfer.reference },
                      { skipAuth: true, skipAuthRefresh: true }
                    );
                    const refreshAccount = response.data?.data?.virtual_account;
                    if (refreshAccount) {
                      setBankTransfer((prev) => ({ ...prev, virtual_account: refreshAccount }));
                    }
                  } catch (error) {
                    toast.error(
                      error.response?.data?.message || 'Could not create a new transfer account'
                    );
                  }
                }}
                onCancel={() => {
                  setBankTransfer(null);
                  setBankTransferSubmitted(false);
                }}
              />
            ) : (
              <BankTransferCheckout
                amount={bankTransfer.amount}
                reference={bankTransfer.reference}
                accounts={bankTransfer.bank_accounts}
                endpoint="/bank-transfer/registration/proof"
                onSubmitted={() => setBankTransferSubmitted(true)}
                onCancel={() => {
                  setBankTransfer(null);
                  setBankTransferSubmitted(false);
                }}
              />
            )}
          </div>
        </div>
      </div>
    )}

    {bankTransferSubmitted && (
      <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-2xl">⏳</div>
          <h2 className="text-lg font-bold text-gray-900">Waiting for confirmation</h2>
          <p className="mt-2 text-sm text-gray-600">
            Your capture was received. A super admin is checking the credit; this screen updates automatically.
          </p>
          <p className="mt-3 font-mono text-xs text-gray-500">{bankTransfer?.reference}</p>
          <button
            type="button"
            onClick={() => {
              setBankTransferSubmitted(false);
              setBankTransfer(null);
            }}
            className="mt-5 w-full rounded-xl py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100"
          >
            I will check back later
          </button>
        </div>
      </div>
    )}

    {bankTransferStatus && (
      <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/60 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
          {bankTransferStatus.status === 'rejected' ? (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-2xl">✕</div>
              <h2 className="text-lg font-bold text-gray-900">Transfer not confirmed</h2>
              <p className="mt-2 text-sm text-gray-600">
                {bankTransferStatus.review_note || 'The transfer could not be confirmed.'}
              </p>
              <button
                type="button"
                onClick={() => setBankTransferStatus(null)}
                className="mt-5 w-full rounded-xl bg-primary-600 py-3 text-sm font-semibold text-white hover:bg-primary-700"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => {
                  setBankTransferStatus(null);
                  setBankTransfer(null);
                }}
                className="mt-2 w-full rounded-xl py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100"
              >
                Close
              </button>
            </>
          ) : (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl">✓</div>
              <h2 className="text-lg font-bold text-gray-900">Registration payment confirmed</h2>
              <p className="mt-2 text-sm text-gray-600">
                Your {bankTransferStatus.user_type === 'landlord' ? 'landlord' : 'tenant'} account has been
                created. Sign in with the password you chose.
              </p>
              <Link
                to="/login"
                className="mt-5 block w-full rounded-xl bg-primary-600 py-3 text-sm font-semibold text-white hover:bg-primary-700"
              >
                Go to sign in
              </Link>
            </>
          )}
        </div>
      </div>
    )}

    {showRegistrationFeeModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-4">
        <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white p-6 shadow-2xl">
          <div className="flex shrink-0 items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-primary-600">
                {t('register.modal_before')}
              </p>
              <h2 className="mt-1 text-xl font-bold text-gray-900">
                {t('register.modal_title')}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowRegistrationFeeModal(false)}
              className="rounded-full p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              aria-label={t('register.modal_title')}
            >
              ×
            </button>
          </div>

          <div className="mt-5 space-y-3 overflow-y-auto pr-1 text-sm text-gray-700">
            <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
              <p className="font-semibold text-blue-900">{t('register.modal_tenant')}</p>
              <p className="mt-1">
                {t('register.modal_tenant_desc')} <strong>{formatNaira(TENANT_REGISTRATION_FEE)}</strong>.
              </p>
            </div>

            <div className="rounded-lg border border-primary-100 bg-primary-50 p-3">
              <p className="font-semibold text-primary-900">{t('register.modal_landlord')}</p>
              <p className="mt-1">
                {t('register.modal_landlord_desc')} <strong>{formatNaira(LANDLORD_REGISTRATION_FEE)}</strong>.
              </p>
            </div>

            {registrationFlags.diaspora_registration && (
              <div className={`rounded-lg border p-3 ${
                formData.is_foreigner
                  ? 'border-emerald-300 bg-emerald-50 ring-2 ring-emerald-200'
                  : 'border-emerald-100 bg-emerald-50'
              }`}>
                <p className="font-semibold text-emerald-900">{t('register.modal_diaspora')}</p>
                <p className="mt-1">
                  {t('register.modal_diaspora_desc')}{' '}
                  <strong>
                    {formatUsd(registrationFlags.diaspora_base_fee_usd ?? DIASPORA_BASE_FEE_USD)}
                  </strong>
                  {registrationFlags.diaspora_base_fee_ngn_estimate ? (
                    <>
                      . {t('register.modal_diaspora_ngn')}{' '}
                      <strong>{formatNaira(registrationFlags.diaspora_base_fee_ngn_estimate)}</strong>.
                    </>
                  ) : (
                    '.'
                  )}
                </p>
                <p className="mt-1 text-xs opacity-80">{t('register.modal_diaspora_vary')}</p>
                <p className="mt-2 border-t border-emerald-200 pt-2 text-xs">
                  {t('register.modal_diaspora_optional')}{' '}
                  {t('register.modal_diaspora_lawyer')}{' '}
                  <strong>
                    {formatUsd(registrationFlags.diaspora_lawyer_fee_usd ?? 15)}
                  </strong>
                  {registrationFlags.diaspora_lawyer_fee_ngn_estimate ? (
                    <> ({t('register.modal_approx')}{' '}<strong>{formatNaira(registrationFlags.diaspora_lawyer_fee_ngn_estimate)}</strong>)</>
                  ) : null}
                  {' · '}
                  {t('register.modal_diaspora_agent')}{' '}
                  <strong>
                    {formatUsd(registrationFlags.diaspora_agent_fee_usd ?? 15)}
                  </strong>
                  {registrationFlags.diaspora_agent_fee_ngn_estimate ? (
                    <> ({t('register.modal_approx')}{' '}<strong>{formatNaira(registrationFlags.diaspora_agent_fee_ngn_estimate)}</strong>)</>
                  ) : null}
                  .
                </p>
              </div>
            )}

            <div className="rounded-lg border border-amber-100 bg-amber-50 p-3">
              <p className="font-semibold text-amber-900">{t('register.modal_optional')}</p>
              <p className="mt-1">
                {t('register.modal_optional_desc')} <strong>{formatNaira(LAWYER_ACCESS_FEE)}</strong>.
                {t('register.modal_optional_desc_2')} <strong>{formatNaira(AGENT_ACCESS_FEE)}</strong>.
              </p>
            </div>

            <p className="text-xs text-gray-500">
              {t('register.modal_footnote')}
            </p>
          </div>

          <div className="mt-6 flex shrink-0 flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setShowRegistrationFeeModal(false)}
              className="btn w-full sm:flex-1"
            >
              {t('register.modal_skip')}
            </button>
            <button
              type="button"
              onClick={() => setShowRegistrationFeeModal(false)}
              className="btn btn-primary w-full sm:flex-1"
            >
              {t('register.modal_understand')}
            </button>
          </div>
        </div>
      </div>
    )}

    {/* LEFT PANEL */}
    <div className="relative hidden w-1/2 overflow-hidden bg-slate-950 text-white md:flex">
      <img
        src="/login-terrace.avif"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-br from-slate-950/90 via-primary-900/80 to-primary-700/80" />
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-primary-500/20 blur-3xl" />
        <div className="absolute -bottom-28 -right-24 h-96 w-96 rounded-full bg-state-500/10 blur-3xl" />
      </div>
      <div className="relative flex w-full flex-col items-center justify-center space-y-6 px-10 text-center">
        <div className="flex justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/20 bg-white/10 backdrop-blur-xl">
            <img src="/rentalhub-mark.svg" className="h-12 w-12 rounded-xl object-contain shadow-sm" alt={t('register.logo_alt')} />
          </div>
        </div>
        <div className="flex flex-col items-center leading-none">
          <span className="amana-mark amana-mark--on-dark text-2xl">Amana</span>
          <span className="text-lg font-bold text-white">Amana RentalHub NG</span>
        </div>
        <h1 className="max-w-md text-4xl font-extrabold leading-tight tracking-tight">{t('register.left_panel_title')}</h1>
        <p className="max-w-md text-lg text-primary-100">
          {t('register.left_panel_desc')}
        </p>
        <p className="text-sm text-white/60">
          {t('register.left_panel_footer')}
        </p>
      </div>
    </div>

    {/* RIGHT PANEL */}
    <div className="flex w-full items-center justify-center px-6 py-12 md:w-1/2">
      <div className="w-full max-w-2xl space-y-6 rounded-2xl bg-white p-8 shadow-elevated ring-1 ring-slate-100 dark:bg-slate-900 dark:ring-slate-800">

        {/* STEP BAR */}
        <div className="flex gap-2">
          {[1,2,3,4].map(s => (
            <div key={s} className={`h-2 flex-1 rounded ${step >= s ? 'bg-primary-600' : 'bg-gray-200'}`} />
          ))}
        </div>

        <div className="space-y-3 text-center">
          <p className="text-sm text-gray-600">
            {t('register.already_account')}{" "}
            <Link to="/login" className="font-medium text-primary-600 hover:text-primary-500">
              {t('register.sign_in')}
            </Link>
          </p>

          {referralCode && formData.referral_code && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-left text-sm text-emerald-800">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold">{t('register.invite_applied')}</p>
                  <p className="mt-0.5 text-emerald-700">
                    {t('register.invite_desc')}
                  </p>
                </div>
                <span className="w-fit rounded-full bg-white px-3 py-1 font-mono text-xs font-semibold text-emerald-700 shadow-sm">
                  {formData.referral_code}
                </span>
              </div>
            </div>
          )}

        </div>

        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity:0,x:40 }} animate={{ opacity:1,x:0 }} exit={{ opacity:0,x:-40 }}>

            {/* STEP 1 — Account Type */}
            {step === 1 && (
              <div className="space-y-6">
                <h2 className="text-xl font-semibold text-center">{t('register.step_1_title')}</h2>

                {/* Registration disabled banner */}
                {!registrationFlags.registration_master_enabled && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {t('register.disabled_global')}
                  </div>
                )}

                {registrationFlags.registration_master_enabled &&
                  !registrationFlags.registration_global_allowed && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {formData.user_type === "landlord"
                      ? t('register.disabled_landlord')
                      : t('register.disabled_tenant')}
                  </div>
                )}

                {registrationFlags.registration_global_allowed &&
                  registrationFlags.registration_location_restricted &&
                  !registrationFlags.registration_allowed &&
                  registrationFlags.registration_access_message && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                      {registrationFlags.registration_access_message}
                    </div>
                  )}

                {/* User type */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{t('register.account_type_label')}</label>
                  <div className="grid grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() =>
                        setFormData(prev => ({
                          ...prev,
                          user_type: 'tenant',
                          add_agent: false,
                          agent_full_name: '',
                          agent_email: '',
                          agent_phone: '',
                        }))
                      }
                      className={`p-4 border-2 rounded-lg text-center transition-colors ${
                        formData.user_type === 'tenant'
                          ? 'border-primary-600 bg-primary-50'
                          : 'border-gray-300 hover:border-primary-300'
                      }`}
                    >
                      <div className="font-semibold">{t('register.tenant')}</div>
                      <div className="text-sm text-gray-600">{t('register.tenant_desc')}</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, user_type: 'landlord' }))}
                      className={`p-4 border-2 rounded-lg text-center transition-colors ${
                        formData.user_type === 'landlord'
                          ? 'border-primary-600 bg-primary-50'
                          : 'border-gray-300 hover:border-primary-300'
                      }`}
                    >
                      <div className="font-semibold">{t('register.landlord')}</div>
                      <div className="text-sm text-gray-600">{t('register.landlord_desc')}</div>
                    </button>
                  </div>
                </div>

                {/* Applicant type */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{t('register.applicant_type_label')}</label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setApplicantType(false)}
                      className={`p-3 border rounded-lg text-sm transition-colors ${
                        !formData.is_foreigner
                          ? 'border-primary-600 bg-primary-50'
                          : 'border-gray-300 hover:border-primary-300'
                      }`}
                    >
                      {t('register.local')}
                    </button>

                    <button
                      type="button"
                      onClick={() => setApplicantType(true)}
                      className={`p-3 border rounded-lg text-sm transition-colors ${
                        formData.is_foreigner
                          ? 'border-primary-600 bg-primary-50'
                          : 'border-gray-300 hover:border-primary-300'
                      }`}
                    >
                      {t('register.foreign')}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={!canContinueAccountTypeStep}
                  className="btn btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('register.continue')}
                </button>
              </div>
            )}

            {/* STEP 2 — Personal Info */}
            {step === 2 && (
              <div className="space-y-4">
                <h2 className="text-xl font-semibold text-center">{t('register.step_2_title')}</h2>

                {/* Full Name */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.full_name')}</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaUser className="text-gray-400" />
                    </div>
                    <input
                      name="full_name"
                      type="text"
                      autoComplete="name"
                      value={formData.full_name}
                      onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, full_name: null })); }}
                      autoFocus
                      className={`input pl-10 ${errors.full_name ? 'border-red-500' : ''}`}
                      placeholder={t('register.full_name_placeholder')}
                    />
                  </div>
                  {errors.full_name && <p className="text-red-500 text-sm mt-1">{errors.full_name}</p>}
                </div>

                {/* Email */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.email')}</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaEnvelope className="text-gray-400" />
                    </div>
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={formData.email}
                      onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, email: null })); }}
                      className={`input pl-10 ${errors.email ? 'border-red-500' : ''}`}
                      placeholder={t('register.email_placeholder')}
                    />
                  </div>
                  {errors.email && <p className="text-red-500 text-sm mt-1">{errors.email}</p>}
                </div>

                {/* Phone */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.phone')}</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaPhone className="text-gray-400" />
                    </div>
                    <input
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      value={formData.phone}
                      onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, phone: null })); }}
                      className={`input pl-10 ${errors.phone ? 'border-red-500' : ''}`}
                      placeholder={t('register.phone_placeholder')}
                    />
                  </div>
                  {errors.phone && <p className="text-red-500 text-sm mt-1">{errors.phone}</p>}
                </div>

                {/* Referral Code */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    {t('register.referral_code')} <span className="text-gray-400">{t('register.referral_optional')}</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaGift className="text-gray-400" />
                    </div>
                    <input
                      name="referral_code"
                      type="text"
                      autoComplete="off"
                      value={formData.referral_code}
                      onChange={(e) => {
                        const value = e.target.value.replace(/\s+/g, '').toUpperCase();
                        setFormData((prev) => ({ ...prev, referral_code: value }));
                        setErrors((prev) => ({ ...prev, referral_code: null }));
                      }}
                      className={`input pl-10 ${errors.referral_code ? 'border-red-500' : ''}`}
                      placeholder={t('register.referral_placeholder')}
                      maxLength={64}
                    />
                  </div>
                  {errors.referral_code ? (
                    <p className="text-red-500 text-sm mt-1">{errors.referral_code}</p>
                  ) : (
                    <p className="text-xs text-gray-500 mt-1">
                      {t('register.referral_hint')}
                    </p>
                  )}
                </div>

                {/* Lawyer Email */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.lawyer_email')} *</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaEnvelope className="text-gray-400" />
                    </div>
                    <input
                      name="lawyer_email"
                      type="email"
                      autoComplete="off"
                      value={formData.lawyer_email}
                      
                      onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, lawyer_email: null })); }}
                      className={`input pl-10 ${errors.lawyer_email ? 'border-red-500' : ''} `}
                      placeholder={t('register.lawyer_placeholder')}
                    />
                  </div>
                  {errors.lawyer_email && <p className="text-red-500 text-sm mt-1">{errors.lawyer_email}</p>}
                  <div className="mt-2 flex items-start">
                    <input
                      id="use_rentalhub_lawyers"
                      type="checkbox"
                      checked={formData.use_rentalhub_lawyers}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFormData((prev) => ({
                          ...prev,
                          use_rentalhub_lawyers: checked,
                        }));
                        setErrors((prev) => ({ ...prev, lawyer_email: null }));
                      }}
                      className="h-4 w-4 text-primary-600 border-gray-300 rounded mt-0.5 cursor-pointer"
                    />
                    <label htmlFor="use_rentalhub_lawyers" className="ml-2 text-sm text-gray-700 cursor-pointer">
                      <span>{t('register.lawyer_checkbox_label')}</span>
                      <p className="text-xs text-gray-500 mt-1">
                        {t('register.lawyer_checkbox_desc')}
                      </p>
                    </label>
                  </div>
                </div>

                {formData.user_type === 'landlord' && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-sm font-semibold text-gray-900">{t('register.agent_heading')}</h3>
                        <p className="text-xs text-gray-600 mt-1">
                          {t('register.agent_desc')}
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-sm font-medium text-gray-700">
                        <input
                          type="checkbox"
                          checked={formData.add_agent}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setFormData((prev) => ({
                              ...prev,
                              add_agent: checked,
                              ...(checked
                                ? {}
                                : {
                                    agent_full_name: '',
                                    agent_email: '',
                                    agent_phone: '',
                                  }),
                            }));
                            if (!checked) {
                              setErrors((prev) => ({
                                ...prev,
                                agent_full_name: null,
                                agent_email: null,
                                agent_phone: null,
                              }));
                            }
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                        />
                        {t('register.agent_add')}
                      </label>
                    </div>

                    {formData.add_agent && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="md:col-span-2">
                          <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.agent_name')}</label>
                          <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                              <FaUser className="text-gray-400" />
                            </div>
                            <input
                              name="agent_full_name"
                              type="text"
                              value={formData.agent_full_name}
                              onChange={(e) => {
                                handleChange(e);
                                setErrors((prev) => ({ ...prev, agent_full_name: null }));
                              }}
                              className={`input pl-10 ${errors.agent_full_name ? 'border-red-500' : ''}`}
                              placeholder={t('register.agent_name_placeholder')}
                            />
                          </div>
                          {errors.agent_full_name && <p className="text-red-500 text-sm mt-1">{errors.agent_full_name}</p>}
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.agent_email')}</label>
                          <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                              <FaEnvelope className="text-gray-400" />
                            </div>
                            <input
                              name="agent_email"
                              type="email"
                              value={formData.agent_email}
                              onChange={(e) => {
                                handleChange(e);
                                setErrors((prev) => ({ ...prev, agent_email: null }));
                              }}
                              className={`input pl-10 ${errors.agent_email ? 'border-red-500' : ''}`}
                              placeholder={t('register.agent_email_placeholder')}
                            />
                          </div>
                          {errors.agent_email && <p className="text-red-500 text-sm mt-1">{errors.agent_email}</p>}
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.agent_phone')}</label>
                          <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                              <FaPhone className="text-gray-400" />
                            </div>
                            <input
                              name="agent_phone"
                              type="tel"
                              value={formData.agent_phone}
                              onChange={(e) => {
                                handleChange(e);
                                setErrors((prev) => ({ ...prev, agent_phone: null }));
                              }}
                              className={`input pl-10 ${errors.agent_phone ? 'border-red-500' : ''}`}
                              placeholder={t('register.agent_phone_placeholder')}
                            />
                          </div>
                          {errors.agent_phone && <p className="text-red-500 text-sm mt-1">{errors.agent_phone}</p>}
                        </div>
                      </div>
                    )}
                                    </div>
                )}

                {formData.user_type === 'landlord' && (
                  <div className="rounded-xl border border-primary-200 bg-primary-50 p-4 space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-sm font-semibold text-gray-900">{t('register.use_rentalhub_agents')}</h3>
                        <p className="text-xs text-gray-600 mt-1">
                          {t('register.rentalhub_agent_desc', { fee: formatNaira(AGENT_ACCESS_FEE) })}
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-sm font-medium text-gray-700">
                        <input
                          id="use_rentalhub_agents"
                          type="checkbox"
                          checked={formData.use_rentalhub_agents}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setFormData((prev) => ({
                              ...prev,
                              use_rentalhub_agents: checked,
                              ...(checked ? { add_agent: false, agent_full_name: '', agent_email: '', agent_phone: '' } : {}),
                            }));
                            if (checked) {
                              setErrors((prev) => ({
                                ...prev,
                                agent_full_name: null,
                                agent_email: null,
                                agent_phone: null,
                              }));
                            }
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                        />
                        {t('register.use_our_agents')}
                      </label>
                    </div>
                    {formData.use_rentalhub_agents && (
                      <div className="mt-2 text-xs text-primary-700">
                        {t('register.agent_auto_assigned')}
                        {!registrationPricing.location_complete && (
                          <div className="mt-1">
                            {t('register.select_location_agent_fee')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-2">
                  <button type="button" onClick={() => setStep(1)} className="btn w-full">{t('register.back')}</button>
                  <button
                    type="button"
                    onClick={() => validateStep() && setStep(3)}
                    disabled={!isStepTwoComplete}
                    className="btn btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {t('register.continue')}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3 — Verification & Location */}
            {step === 3 && (
              <div className="space-y-4">
                <h2 className="text-xl font-semibold text-center">{t('register.step_3_title')}</h2>

                {errors.verification && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
                    {errors.verification}
                  </div>
                )}

                {/* NIN (local applicants) */}
                {!formData.is_foreigner && registrationFlags.nin_number && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.nin_label')}</label>
                    <input
                      name="nin"
                      value={formData.nin}
                      onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, nin: null })); }}
                      className={inputClass('nin')}
                      placeholder={t('register.nin_placeholder')}
                    />
                    {errors.nin && <p className="text-red-500 text-sm mt-1">{errors.nin}</p>}
                  </div>
                )}

                {/* Passport + Nationality (foreigners) */}
                {formData.is_foreigner && registrationFlags.passport_number && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.passport_label')}</label>
                      <input
                        name="international_passport_number"
                        value={formData.international_passport_number}
                        onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, passport: null })); }}
                        className={inputClass('passport')}
                        placeholder={t('register.passport_placeholder')}
                      />
                      {errors.passport && <p className="text-red-500 text-sm mt-1">{errors.passport}</p>}
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.passport_country_label')}</label>
                      {registrationFlags.passport_country_choices?.length ? <select name="nationality" value={formData.nationality} onChange={handleChange} className={inputClass('nationality')}>
                        <option value="">{t('register.nationality_placeholder')}</option>
                        {registrationFlags.passport_country_choices.map(item => <option key={item.code} value={item.name}>{countryLabels?.of(item.code) || item.name}</option>)}
                      </select> : <input name="nationality" value={formData.nationality} onChange={handleChange} className={inputClass('nationality')} placeholder={t('register.nationality_placeholder')} />}
                      {errors.nationality && <p className="text-red-500 text-sm mt-1">{errors.nationality}</p>}
                    </div>
                    <div>
                      <label htmlFor="passport-document" className="mb-1 block text-sm font-medium text-gray-700">{t('register.passport_image_label')}</label>
                      <input id="passport-document" type="file" accept="image/jpeg,image/png" disabled={loading || passportPreparing} className="block w-full rounded-lg border p-3 text-sm" onChange={async event => {
                        const file = event.target.files?.[0]; if (!file) return; setPassportPreparing(true);
                        try { const image = await preparePassportDocument(file); setFormData(current => ({ ...current, passport_document_image: image })); }
                        catch (error) { setFormData(current => ({ ...current, passport_document_image: '' })); toast.error(error.message || t('register.passport_image_required')); }
                        finally { setPassportPreparing(false); }
                      }} />
                      <p className="mt-2 text-xs text-gray-600">{t('register.passport_image_help')}</p>
                      {formData.passport_document_image ? <img src={formData.passport_document_image} alt={t('register.passport_image_label')} className="mx-auto mt-3 max-h-40 max-w-full rounded-lg object-contain" /> : null}
                    </div>
                  </>
                )}

                <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">{t('register.registration_location')}</h3>
                    <p className="mt-1 text-xs text-gray-600">
                      {formData.user_type === 'tenant'
                        ? t('register.location_hint_tenant')
                        : t('register.location_hint_landlord')}
                    </p>
                  </div>

                  {registrationFlags.registration_location_restricted &&
                    !registrationFlags.registration_allowed &&
                    registrationFlags.registration_access_message && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                        {registrationFlags.registration_access_message}
                      </div>
                    )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        {t('register.state')}{requiresRegistrationPayment ? ' *' : ''}
                      </label>
                      <select
                        name="state_id"
                        value={formData.state_id}
                        onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, state: null })); }}
                        className={inputClass('state')}
                      >
                        <option value="">{t('register.select_state')}</option>
                        {locationOptions.map(s => (
                          <option key={s.id} value={s.id}>{s.state_name}</option>
                        ))}
                      </select>
                      {errors.state && <p className="text-red-500 text-sm mt-1">{errors.state}</p>}
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        {t('register.lga')}{requiresRegistrationPayment ? ' *' : ''}
                      </label>
                      <select
                        name="lga_name"
                        value={formData.lga_name}
                        onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, lga: null })); }}
                        className={inputClass('lga')}
                        disabled={!formData.state_id}
                      >
                        <option value="">{t('register.select_lga')}</option>
                        {availableLgas.map(l => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                      </select>
                      {requiresRegistrationPayment && !registrationPricing.location_complete && formData.state_id && formData.lga_name && (
                        <p className="text-xs text-blue-600 mt-1">
                          {t('register.confirming_pricing')}
                        </p>
                      )}
                      {errors.lga && <p className="text-red-500 text-sm mt-1">{errors.lga}</p>}
                    </div>
                  </div>

                  {requiresPayment && formData.state_id && formData.lga_name && registrationPricing.location_complete && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                      {t('register.exact_fee', { amount: formatNaira(displayedRegistrationAmount) })}
                    </div>
                  )}

                  {formData.user_type === 'tenant' && formData.state_id && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h4 className="text-sm font-semibold text-emerald-900">
                            {t('register.available_properties')}
                          </h4>
                          <p className="mt-1 text-xs text-emerald-800">
                            {formData.lga_name
                              ? t('register.showing_inventory_lga', { lga: formData.lga_name, state: selectedStateOption?.state_name || '' })
                              : t('register.showing_inventory_state', { state: selectedStateOption?.state_name || 'your selected state' })}
                          </p>
                        </div>
                        <Link
                          to={registrationLocationBrowseUrl}
                          className="text-sm font-medium text-emerald-700 hover:text-emerald-800"
                        >
                          {t('register.browse_all')}
                        </Link>
                      </div>

                      {locationPreviewLoading ? (
                        <p className="mt-3 text-sm text-emerald-800">{t('register.loading_properties')}</p>
                      ) : locationPreviewProperties.length > 0 ? (
                        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {locationPreviewProperties.map((property) => (
                            <Link
                              key={property.id}
                              to={`/properties/${property.id}`}
                              className="rounded-lg border border-emerald-200 bg-white p-3 transition hover:border-emerald-300"
                            >
                              <p className="font-medium text-gray-900">{property.title}</p>
                              <p className="mt-1 text-xs text-gray-600">
                                {[property.area, property.city, property.state_name].filter(Boolean).join(', ')}
                              </p>
                              <p className="mt-2 text-sm font-semibold text-emerald-700">
                                ₦{Number(property.rent_amount || 0).toLocaleString()} / {property.payment_frequency || 'yearly'}
                              </p>
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-3 text-sm text-emerald-800">
                          {t('register.no_properties')}
                        </p>
                      )}

                      {locationPreviewNote && (
                        <p className="mt-3 text-xs text-amber-700">{locationPreviewNote}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex gap-2">
                  <button type="button" onClick={() => setStep(2)} className="btn w-full">{t('register.back')}</button>
                  <button
                    type="button"
                    onClick={() => validateStep() && setStep(4)}
                    disabled={!isStepThreeComplete}
                    className="btn btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {t('register.continue')}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4 — Password & Submit */}
            {step === 4 && (
              <form onSubmit={handleSubmit} ref={registrationFormRef} className="space-y-4">

                {/* Payment notice */}
                {requiresPayment && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
                    <p className="font-semibold text-blue-900">{t('register.payment_summary')}</p>
                    <div className="mt-2 space-y-1">
                      {requiresRegistrationPayment && (
                        <div className="flex justify-between gap-3">
                          <span>{formData.user_type === 'tenant' ? t('register.tenant_account_creation') : t('register.landlord_account_creation')}</span>
                          <span className="font-semibold">{formatNaira(baseAmount)}</span>
                        </div>
                      )}
                      {requiresLawyerPayment && (
                        <div className="flex justify-between gap-3">
                          <span>{t('register.rentalhub_lawyer_access')}</span>
                          <span className="font-semibold">{formatNaira(LAWYER_ACCESS_FEE)}</span>
                        </div>
                      )}
                      {requiresAgentPayment && (
                        <div className="flex justify-between gap-3">
                          <span>{t('register.rentalhub_agent_access')}</span>
                          <span className="font-semibold">{formatNaira(AGENT_ACCESS_FEE)}</span>
                        </div>
                      )}
                    </div>
                    <div className="mt-3 flex justify-between border-t border-blue-200 pt-2 font-semibold text-blue-900">
                      <span>{t('register.total_due')}</span>
                      <span>{formatNaira(displayedRegistrationAmount)}</span>
                    </div>
                    {!registrationPricing.location_complete && (
                      <div className="mt-2 text-xs text-blue-700">
                        {t('register.select_location_exact_fee')}
                      </div>
                    )}
                  </div>
                )}

                {/* Password */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.password')}</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaLock className="text-gray-400" />
                    </div>
                    <input
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={formData.password}
                      onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, password: null })); }}
                      className={`input pl-10 pr-10 ${errors.password ? 'border-red-500' : ''}`}
                      placeholder={t('registrationDraft.password_placeholder')}
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(p => !p)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500"
                    >
                      {showPassword ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                  {errors.password && <p className="text-red-500 text-sm mt-1">{errors.password}</p>}
                  {/* Password strength indicator */}
                  {formData.password && (() => {
                    const strength = getPasswordStrength(formData.password);
                    return (
                      <div className="mt-2 space-y-1">
                        <div className="h-1.5 w-full bg-gray-200 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full transition-all duration-300 ${strength.bar} ${strength.color}`} />
                        </div>
                        <p className={`text-xs font-medium ${strength.text}`}>
                          {t('register.password_strength')}: {strength.label}
                        </p>
                      </div>
                    );
                  })()}
                </div>

                {/* Confirm Password */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('register.confirm_password')}</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <FaLock className="text-gray-400" />
                    </div>
                    <input
                      name="confirm_password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={formData.confirm_password}
                      onChange={(e) => { handleChange(e); setErrors(p => ({ ...p, confirm: null })); }}
                      className={`input pl-10 pr-10 ${
                        formData.confirm_password && formData.password !== formData.confirm_password
                          ? 'border-red-500'
                          : formData.confirm_password && formData.password === formData.confirm_password
                          ? 'border-green-500'
                          : errors.confirm ? 'border-red-500' : ''
                      }`}
                      placeholder={t('register.confirm_placeholder')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(p => !p)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500"
                    >
                      {showConfirmPassword ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                  {/* Live mismatch / match feedback */}
                  {formData.confirm_password && (
                    formData.password !== formData.confirm_password
                      ? <p className="text-red-500 text-xs mt-1">{t('register.password_mismatch')}</p>
                      : <p className="text-green-600 text-xs mt-1">{t('register.passwords_match')}</p>
                  )}
                  {errors.confirm && !formData.confirm_password && (
                    <p className="text-red-500 text-sm mt-1">{errors.confirm}</p>
                  )}
                </div>

                {/* Terms */}
                <div className="flex items-start">
                  <input
                    id="terms"
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      setTermsAccepted(e.target.checked);
                      setErrors((prev) => ({ ...prev, terms: null }));
                    }}
                    className="h-4 w-4 text-primary-600 border-gray-300 rounded mt-1 cursor-pointer"
                  />
                  <label htmlFor="terms" className="ml-2 block text-sm text-gray-900 cursor-pointer">
                    {t('register.terms')}{' '}
                    <Link to="/terms" className="text-primary-600 hover:text-primary-500">{t('register.terms_link')}</Link>
                    {' '}{t('register.and')}{' '}
                    <Link to="/privacy" className="text-primary-600 hover:text-primary-500">{t('register.privacy_link')}</Link>
                  </label>
                </div>
                {errors.terms && <p className="text-red-500 text-sm mt-1">{errors.terms}</p>}
                <p className="mt-2 text-xs leading-5 text-gray-500">
                  {t(
                    'register.identity_payment_notice',
                    'If you choose bank transfer, a collection account may be opened in your name by our regulated banking partner. For that purpose only, it receives the name and, where the partner bank requires it, the NIN from your verified identity record. It does not hold your wallet balance.'
                  )}
                </p>

                <TurnstileWidget
                  ref={turnstileRef}
                  action="rentalhub_register"
                  onToken={setTurnstileToken}
                  onExpire={() => setTurnstileToken(null)}
                  onError={() => setTurnstileToken(null)}
                />

                <div className="flex gap-2">
                  <button type="button" onClick={() => setStep(3)} className="btn w-full">{t('register.back')}</button>

                  <button
                    type="submit"
                    disabled={submitDisabled}
                    className="btn btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                                        {loading
                      ? t('register.submitting')
                      : requiresPayment
                      ? t('register.pay_amount', { amount: formatNaira(displayedRegistrationAmount) })
                      : t('register.submit')}
                  </button>
                </div>

              </form>
            )}

          </motion.div>
        </AnimatePresence>

      </div>
    </div>
      <FloatingContactWidget />
      <WhatsAppBotWidget />
  </div>
);
};

export default Register;
