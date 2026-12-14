const express = require('express');
const { assertBcryptPasswordLength } = require('../config/utils/passwordPolicy');
const { body } = require('express-validator');
const authController = require('../controllers/authController');
const { uploadPassportLocal, validateFileMagicBytesMiddleware } = require('../config/middleware/upload');
const { authenticate, optionalAuthenticate, requireAdminOrSuperAdmin } = require('../config/middleware/auth');
const { checkLoginRateLimit } = require('../config/middleware/loginRateLimiter');
const { authSensitiveLimiter, verificationOpsLimiter, otpLimiter, otpSendLimiter, passwordResetLimiter, registrationLimiter, sensitiveActionLimiter }
= require('../config/middleware/securityRateLimiters');
const { requireTurnstile } = require('../config/middleware/turnstileVerify');

const router = express.Router();

const registerValidators = [
  body('email')
    .isEmail()
    .withMessage('Please enter a valid email address')
    .normalizeEmail(),
  body('phone')
    .trim()
    .customSanitizer((value) => String(value || '').replace(/\s+/g, ''))
    .matches(/^\+?\d{10,15}$/)
    .withMessage('Please enter a valid phone number (10-15 digits, optional +)'),
  body('password')
    .hide().custom(assertBcryptPasswordLength).bail()
    .isLength({ min: 10 })
    .withMessage('Password must be at least 10 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{10,}$/)
    .withMessage('Password must include uppercase, lowercase, number, and special character'),
  body('full_name')
    .trim()
    .notEmpty()
    .withMessage('Full name is required'),
  body('lawyer_email')
    .isEmail()
    .withMessage('One lawyer email is required at registration')
    .normalizeEmail(),
  body('is_foreigner')
    .optional()
    .isBoolean()
    .withMessage('is_foreigner must be true or false'),
  body('identity_document_type')
    .optional()
    .isIn(['nin', 'passport'])
    .withMessage('identity_document_type must be nin or passport'),
  body('nin')
    .optional({ checkFalsy: true })
    .matches(/^\d{11}$/)
    .withMessage('NIN must be exactly 11 digits'),
  body('international_passport_number')
    .optional({ checkFalsy: true })
    .isLength({ min: 6, max: 20 })
    .withMessage('International passport number must be 6-20 characters'),
  body('nationality')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ min: 2, max: 80 })
    .withMessage('Nationality must be between 2 and 80 characters'),
  body('state_id')
    .optional({ checkFalsy: true })
    .isInt({ min: 1 })
    .withMessage('State must be valid'),
  body('lga_name')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage('Local government area must be between 2 and 120 characters'),
  body('agent_full_name')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ min: 2, max: 255 })
    .withMessage('Agent full name must be between 2 and 255 characters'),
  body('agent_email')
    .optional({ checkFalsy: true })
    .isEmail()
    .withMessage('Agent email must be valid')
    .normalizeEmail(),
  body('agent_phone')
    .optional({ checkFalsy: true })
    .trim()
    .customSanitizer((value) => String(value || '').replace(/\s+/g, ''))
    .matches(/^\+?\d{10,15}$/)
    .withMessage('Agent phone must be a valid phone number (10-15 digits, optional +)'),
  body('user_type')
    .isIn(['landlord', 'tenant'])
    .withMessage('User type must be tenant or landlord'),
  body('referral_code')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ max: 64 })
    .withMessage('Referral code is too long')
    .matches(/^[A-Za-z0-9_-]+$/)
    .withMessage('Referral code is invalid'),
];

// ================= ROUTES =================

router.get('/registration-flags', authController.getRegistrationFlags);
const registrationPhoneAttemptLimiter = (req, res, next) => (req.body.phone_verification_token ? verificationOpsLimiter : otpLimiter)(req, res, next);
router.post('/register/payment/verify-phone', optionalAuthenticate, registrationPhoneAttemptLimiter, registerValidators, authController.verifyRegistrationPaymentPhone);
router.post('/register/verify-phone', registrationPhoneAttemptLimiter, registerValidators, authController.verifyRegistrationFreePhone);
router.post('/register/phone/resend', otpSendLimiter, registerValidators, authController.resendRegistrationPhone);


router.post(
  '/register/payment',
  otpSendLimiter,
  optionalAuthenticate,
  requireTurnstile('rentalhub_register'),
  registrationLimiter,
  registerValidators,
  authController.initializeRegistrationPayment
);

router.post(
  '/register/payment/complete/:reference',
  registrationLimiter,
  authController.completeRegistrationAfterPayment
);

router.post(
  '/register/tenant-payment',
  otpSendLimiter,
  requireTurnstile('rentalhub_register'),
  registrationLimiter,
  registerValidators,
  authController.initializeRegistrationPayment
);

router.post(
  '/register/tenant-payment/complete/:reference',
  registrationLimiter,
  authController.completeRegistrationAfterPayment
);

router.post(
  '/register/payment/foreign-card/:reference',
  registrationLimiter,
  authController.payForeignCardAdjustment
);

router.get(
  '/register/payment/status/:reference',
  registrationLimiter,
  authController.getRegistrationPaymentStatus
);

router.post(
  '/register/payment/otp/:reference',
  registrationLimiter,
  otpSendLimiter,
  authController.sendRegistrationPaymentOTP
);

// Two-factor authentication (TOTP + SMS fallback) for withdrawals
router.get('/2fa/status', authenticate, authController.getTwoFactorStatus);
router.get('/2fa/check', ...require('../services/dashboardMfaCheck').handlers());
router.post('/2fa/totp/setup', authenticate, sensitiveActionLimiter, authController.setupTotp);
router.post('/2fa/totp/confirm', authenticate, sensitiveActionLimiter, authController.confirmTotp);
router.post('/2fa/totp/disable', authenticate, sensitiveActionLimiter, authController.disableTotp);
router.post('/2fa/send-withdrawal-otp', authenticate, otpSendLimiter, authController.sendWithdrawalOtp);

// Register new user (Landlord or Tenant)
router.post(
  '/register',
  otpSendLimiter,
  requireTurnstile('rentalhub_register'),
  registrationLimiter,
  registerValidators,
  authController.register
);


router.post(
  '/login',
  requireTurnstile('rentalhub_login'),
  checkLoginRateLimit,
  authController.login
);

const googleCustomer = require('../services/googleCustomerSignin');
router.post('/2fa/verify', authenticate, sensitiveActionLimiter, authController.verifyDashboardMfa);
router.post('/google/start', authSensitiveLimiter, googleCustomer.start);
router.get('/google/mobile/:id', authSensitiveLimiter, googleCustomer.browserConfig);
router.post('/google/mobile/exchange', authSensitiveLimiter, googleCustomer.exchange);
router.post('/google', authSensitiveLimiter, authController.googleAuth);

router.post(
  '/lawyer/accept-invite',
  [
    requireTurnstile('rentalhub_lawyer_invite'),
    body('token').trim().notEmpty(),
    body('full_name').trim().notEmpty(),
    body('chamber_name').trim().notEmpty(),
    body('chamber_phone')
      .trim()
      .customSanitizer(v => String(v || '').replace(/\s+/g, ''))
      .matches(/^\+?\d{10,15}$/),
    body('phone')
      .trim()
      .customSanitizer(v => String(v || '').replace(/\s+/g, ''))
      .matches(/^\+?\d{10,15}$/),
    body('password')
      .hide().custom(assertBcryptPasswordLength).bail()
      .isLength({ min: 10 })
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{10,}$/)
      .withMessage('Password must be 10+ characters with uppercase, lowercase, number, and special character'),
  ],
  authController.acceptLawyerInvite
);

router.post(
  '/lawyer/accept-platform-invite',
  [
    requireTurnstile('rentalhub_lawyer_invite'),
    body('token').trim().notEmpty(),
    body('full_name').trim().notEmpty(),
    body('chamber_name').trim().notEmpty(),
    body('chamber_phone')
      .trim()
      .customSanitizer(v => String(v || '').replace(/\s+/g, ''))
      .matches(/^\+?\d{10,15}$/),
    body('phone')
      .trim()
      .customSanitizer(v => String(v || '').replace(/\s+/g, ''))
      .matches(/^\+?\d{10,15}$/),
    body('password')
      .hide().custom(assertBcryptPasswordLength).bail()
      .isLength({ min: 10 })
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{10,}$/)
      .withMessage('Password must be 10+ characters with uppercase, lowercase, number, and special character'),
  ],
  authController.acceptPlatformLawyerInvite
);

router.post(
  '/agent/accept-invite',
  [
    requireTurnstile('rentalhub_agent_invite'),
    body('token').trim().notEmpty(),
    body('full_name').trim().notEmpty(),
    body('phone')
      .trim()
      .customSanitizer(v => String(v || '').replace(/\s+/g, ''))
      .matches(/^\+?\d{10,15}$/),
    body('password')
      .hide().custom(assertBcryptPasswordLength).bail()
      .isLength({ min: 10 })
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{10,}$/)
      .withMessage('Password must be 10+ characters with uppercase, lowercase, number, and special character'),
  ],
  authController.acceptAgentInvite
);

router.get(
  '/lawyer-invites',
  authenticate,
  requireAdminOrSuperAdmin,
  authController.getLawyerInvites
);

router.patch(
  '/lawyer-invites/:inviteId/resend',
  authenticate,
  requireAdminOrSuperAdmin,
  authController.resendLawyerInvite
);

router.patch(
  '/lawyer-invites/:inviteId/email',
  [
    authenticate,
    requireAdminOrSuperAdmin,
    body('lawyer_email').isEmail().normalizeEmail(),
  ],
  authController.updateLawyerInviteEmail
);

router.post(
  '/verify-otp',
  otpLimiter,
  [
    body('phone').trim().notEmpty(),
    body('otp').trim().notEmpty(),
  ],
  authController.verifyLawyerOtp
);

router.get('/verify-email/:token', authController.verifyEmail);
router.post('/resend-verification', authSensitiveLimiter, authController.resendVerification);

router.post('/send-phone-otp', authenticate, otpSendLimiter, authController.sendPhoneOTP);
router.get('/phone-otp-delivery', authenticate, authController.getPhoneOtpDelivery);
router.post('/verify-phone', authenticate, otpLimiter, authController.verifyPhone);

router.post(
  '/upload-passport',
  authenticate,
  sensitiveActionLimiter,
  uploadPassportLocal,
  validateFileMagicBytesMiddleware,
  require('../config/middleware/upload').reprocessPassportImage,
  require('../config/middleware/upload').scanUploadForMalware,
  authController.uploadPassport
);

router.post(
  '/check-lawyer-passport-fraud',
  authenticate,
  uploadPassportLocal,
  validateFileMagicBytesMiddleware,
  authController.checkLawyerPassportForFraud
);

router.use(require('./webSessions'));
router.get('/me', authenticate, authController.getCurrentUser);
router.post('/refresh-token', authSensitiveLimiter, authController.refreshToken);
router.post('/logout', authenticate, authController.logout);

router.post(
  '/forgot-password',
  requireTurnstile('rentalhub_forgot_password'),
  authSensitiveLimiter,
  [body('email').isEmail().normalizeEmail()],
  authController.forgotPassword
);

router.post(
  '/reset-password/:token',
  requireTurnstile('rentalhub_reset_password'),
  passwordResetLimiter,
  [body('password')
    .hide().custom(assertBcryptPasswordLength).bail()
    .isLength({ min: 10 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{10,}$/)
    .withMessage('Password must be 10+ characters with uppercase, lowercase, number, and special character')],
  authController.resetPassword
);

module.exports = router;
