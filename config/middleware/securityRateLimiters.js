const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const redis = require('../utils/redis');
const { createTranslationLimiter } = require('./translationRateLimiter');

// Named Redis or process-local buckets isolate limits; persistent
// account lockouts remain database-backed.
const { MemoryStore } = rateLimit;

class RedisRateLimitStore {
  constructor(bucket) {
    this.memory = new MemoryStore();
    this.windowMs = 60 * 1000;
    this.bucket = bucket || 'default';
  }

  init(options) {
    this.memory.init(options);
    this.windowMs = options.windowMs;
    this.prefix = options.prefix || this.bucket + ':';
  }

  _hash(key) {
    return crypto
      .createHash('sha256')
      .update(`${this.bucket}:${this.prefix}:${key}`)
      .digest('hex');
  }

  async increment(key) {
    if (!redis) return this.memory.increment(key);
    try {
      const hashed = this._hash(key);
      if (typeof redis.incrementWithExpiry === "function") {
        const { count, ttl } = await redis.incrementWithExpiry(hashed, this.windowMs);
        return { totalHits: count, resetTime: new Date(Date.now() + ttl) };
      }
      const count = await redis.incr(hashed);
      if (count === 1) await redis.pexpire(hashed, this.windowMs);
      let ttl=typeof redis.pttl === 'function' ? await redis.pttl(hashed) : this.windowMs;
      if(ttl<0){await redis.pexpire(hashed,this.windowMs);ttl=this.windowMs;}
      return { totalHits: count, resetTime: new Date(Date.now() + ttl) };
    } catch (error) {
      return this.memory.increment(key);
    }
  }

  async decrement(key) {
    if (!redis) return this.memory.decrement(key);
    try {
      await redis.decr(this._hash(key));
    } catch (error) {
      await this.memory.decrement(key);
    }
  }

  async resetKey(key) {
    if (!redis) return this.memory.resetKey(key);
    try {
      await redis.del(this._hash(key));
    } catch (error) {
      await this.memory.resetKey(key);
    }
  }
}

const buildLimiter = ({ name, windowMs, max, message, keyGenerator, skip }) => {
  const counted=Symbol(name || message);
  const middleware=rateLimit({
    windowMs,
    max,
    ...(keyGenerator ? { keyGenerator } : {}),
    ...(skip ? {skip} : {}),
    store: new RedisRateLimitStore(name || message),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message,
    },
  });
  return Object.assign((req,res,next)=>{if(req[counted])return next();req[counted]=true;return middleware(req,res,next);},middleware);
};

const authSensitiveLimiter = buildLimiter({
  skip: req => req.method === 'GET' && ['/me','/session','/2fa/status','/2fa/check'].includes(req.path),
  windowMs: Number(process.env.AUTH_SENSITIVE_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.AUTH_SENSITIVE_MAX) || 25,
  message: 'Too many authentication/security requests. Try again shortly.',
});

const paymentOpsLimiter = buildLimiter({
  windowMs: Number(process.env.PAYMENT_OPS_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.PAYMENT_OPS_MAX) || 60,
  message: 'Too many payment-related requests. Please slow down.',
});

const verificationOpsLimiter = buildLimiter({
  windowMs: Number(process.env.VERIFICATION_OPS_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.VERIFICATION_OPS_MAX) || 40,
  message: 'Too many verification requests. Please wait and retry.',
});

const financeOpsLimiter = buildLimiter({
  windowMs: Number(process.env.FINANCE_OPS_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.FINANCE_OPS_MAX) || 80,
  message: 'Too many financial operations. Please wait and retry.',
});

const supportCustomerLookupLimiter = buildLimiter({name:'support-customer-lookup',windowMs:60*1000,max:60,message:'Too many customer lookups. Please wait a moment and retry.'});

const sensitiveActionLimiter = buildLimiter({
  windowMs: Number(process.env.SENSITIVE_ACTION_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.SENSITIVE_ACTION_MAX) || 12,
  message: 'Too many sensitive requests. Please wait and retry.',
});

const criticalFinanceOpsLimiter = buildLimiter({
  windowMs: Number(process.env.CRITICAL_FINANCE_OPS_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.CRITICAL_FINANCE_OPS_MAX) || 10,
  message: 'Too many high-risk financial requests. Please wait and retry.',
});

const recruitmentApplyLimiter = buildLimiter({
  windowMs: Number(process.env.RECRUITMENT_APPLY_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.RECRUITMENT_APPLY_MAX) || 20,
  message: 'Too many recruitment application requests. Please wait and retry.',
});

const recruitmentPaymentLimiter = buildLimiter({
  windowMs: Number(process.env.RECRUITMENT_PAYMENT_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.RECRUITMENT_PAYMENT_MAX) || 20,
  message: 'Too many recruitment payment requests. Please wait and retry.',
});

const recruitmentInterviewLimiter = buildLimiter({
  windowMs: Number(process.env.RECRUITMENT_INTERVIEW_WINDOW_MS) || 60 * 1000,
  max: Number(process.env.RECRUITMENT_INTERVIEW_MAX) || 120,
  message: 'Too many recruitment interview requests. Please slow down.',
});

const contactFormLimiter = buildLimiter({
  windowMs: Number(process.env.CONTACT_FORM_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.CONTACT_FORM_MAX) || 5,
  message: 'Too many contact form submissions. Please wait 15 minutes and try again.',
});

const guestSupportLookupLimiter = buildLimiter({
  windowMs: Number(process.env.GUEST_SUPPORT_LOOKUP_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.GUEST_SUPPORT_LOOKUP_MAX) || 20,
  message: 'Too many guest support access attempts. Please wait and try again.',
});

const guestSupportReadLimiter = buildLimiter({
  windowMs: Number(process.env.GUEST_SUPPORT_READ_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.GUEST_SUPPORT_READ_MAX) || 120,
  message: 'Too many guest support requests. Please slow down.',
});

const guestSupportWriteLimiter = buildLimiter({
  windowMs: Number(process.env.GUEST_SUPPORT_WRITE_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.GUEST_SUPPORT_WRITE_MAX) || 30,
  message: 'Too many guest support replies. Please wait and try again.',
});

const guestSupportPresenceLimiter = buildLimiter({
  windowMs: Number(process.env.GUEST_SUPPORT_PRESENCE_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.GUEST_SUPPORT_PRESENCE_MAX) || 240,
  message: 'Too many guest support presence requests. Please slow down.',
});

const typingLimiter = buildLimiter({
  windowMs: Number(process.env.TYPING_WINDOW_MS) || 1000,
  max: Number(process.env.TYPING_MAX) || 5,
  message: 'Too many typing indicator requests. Please slow down.',
});

// Dedicated OTP brute-force protection — very tight limits
const otpLimiter = buildLimiter({
  windowMs: Number(process.env.OTP_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.OTP_MAX) || 5,
  message: 'Too many OTP verification attempts. Please wait 15 minutes and try again.',
});

const otpSendLimiter = buildLimiter({
  windowMs: Number(process.env.OTP_SEND_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.OTP_SEND_MAX) || 3,
  message: 'Too many OTP send requests. Please wait 10 minutes and try again.',
});

const passwordResetLimiter = buildLimiter({
  windowMs: Number(process.env.PASSWORD_RESET_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.PASSWORD_RESET_MAX) || 3,
  message: 'Too many password reset attempts. Please wait 15 minutes and try again.',
});

const registrationLimiter = buildLimiter({
  windowMs: Number(process.env.REGISTRATION_WINDOW_MS) || 60 * 60 * 1000,
  max: Number(process.env.REGISTRATION_MAX) || 5,
  message: 'Too many registration attempts. Please wait an hour and try again.',
});

// A complete guided tour legitimately emits several events per step. This
// dedicated ceiling still prevents a compromised client from flooding the
// analytics table without penalising normal API traffic.
const tourEventLimiter = buildLimiter({
  windowMs: Number(process.env.TOUR_EVENT_WINDOW_MS) || 5 * 60 * 1000,
  max: Number(process.env.TOUR_EVENT_MAX) || 180,
  message: 'Too many guided-tour events. Please wait briefly and continue.',
});

// Twilio Access Tokens are minted per agent availability request. Admin
// sessions are required, but a stolen admin token could otherwise mint
// unlimited voice tokens — this ceiling bounds that blast radius.
const callNotificationLimiter = buildLimiter({ name: 'call-notification', windowMs: 60 * 1000, max: 120, message: 'Too many call notification requests. Please wait briefly.' });

const voiceTokenLimiter = buildLimiter({
  windowMs: Number(process.env.VOICE_TOKEN_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.VOICE_TOKEN_MAX) || 30,
  message: 'Too many voice token requests. Please wait and retry.',
});

const assistantReadLimiter = buildLimiter({name:'account-assistant',windowMs:60 * 1000,max:30,message:'Please wait a moment before asking another question.'});

const assistedRegistrationQuoteLimiter = buildLimiter({ name: 'assisted-registration-quote', windowMs: 60 * 60 * 1000, max: 120, keyGenerator: req => String(req.user.id), message: 'Too many fee reviews. Please try again later.' });
const assistedRegistrationCreateLimiter = buildLimiter({ name: 'assisted-registration-create', windowMs: 60 * 60 * 1000, max: 60, keyGenerator: req => String(req.user.id), message: 'Too many assisted registrations. Please try again later.' });
const mobileTelemetryLimiter = buildLimiter({
  name: 'mobile-telemetry',
  windowMs: Number(process.env.MOBILE_TELEMETRY_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.MOBILE_TELEMETRY_MAX) || 30,
  keyGenerator: req => req.user?.id ? `user:${req.user.id}` : `ip:${req.ip}`,
  message: 'Too many mobile telemetry requests. Please try again shortly.',
});


const staffVerificationLookupLimiter = buildLimiter({
  name: 'staff-verification-lookup',
  windowMs: Number(process.env.STAFF_LOOKUP_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.STAFF_LOOKUP_MAX) || 40,
  message: 'Too many staff verification lookups. Please wait a few minutes and try again.',
});

const staffChallengeCreateLimiter = buildLimiter({
  name: 'staff-challenge-create',
  windowMs: Number(process.env.STAFF_CHALLENGE_CREATE_WINDOW_MS) || 10 * 60 * 1000,
  max: Number(process.env.STAFF_CHALLENGE_CREATE_MAX) || 12,
  message: 'Too many live confirmation requests. Please wait a few minutes before retrying.',
});

const staffChallengePollLimiter = buildLimiter({
  name: 'staff-challenge-poll',
  windowMs: Number(process.env.STAFF_CHALLENGE_POLL_WINDOW_MS) || 5 * 60 * 1000,
  max: Number(process.env.STAFF_CHALLENGE_POLL_MAX) || 120,
  message: 'Too many status checks. Please wait briefly.',
});

const staffImpersonationReportLimiter = buildLimiter({
  name: 'staff-impersonation-report',
  windowMs: Number(process.env.STAFF_IMPERSONATION_WINDOW_MS) || 30 * 60 * 1000,
  max: Number(process.env.STAFF_IMPERSONATION_MAX) || 5,
  message: 'Too many impersonation reports submitted from this network. Please wait before submitting another.',
});


// Translation never falls back to process-local memory. See
// translationRateLimiter.js for the shared-store/fail-closed behaviour.
const translationLimiter = createTranslationLimiter({ env: process.env });

module.exports = {
  staffVerificationLookupLimiter,
  staffChallengeCreateLimiter,
  staffChallengePollLimiter,
  staffImpersonationReportLimiter,

  translationLimiter,
  closeTranslationLimiter: () => translationLimiter.close?.(),

  assistedRegistrationQuoteLimiter,
  assistedRegistrationCreateLimiter,
  assistantReadLimiter,
  authSensitiveLimiter,
  paymentOpsLimiter,
  verificationOpsLimiter,
  financeOpsLimiter,
  sensitiveActionLimiter,
  supportCustomerLookupLimiter,
  criticalFinanceOpsLimiter,
  recruitmentApplyLimiter,
  recruitmentPaymentLimiter,
  recruitmentInterviewLimiter,
  contactFormLimiter,
  guestSupportLookupLimiter,
  guestSupportReadLimiter,
  guestSupportWriteLimiter,
  guestSupportPresenceLimiter,
  typingLimiter,
  otpLimiter,
  otpSendLimiter,
  passwordResetLimiter,
  registrationLimiter,
  tourEventLimiter,
  voiceTokenLimiter,
  callNotificationLimiter,
  mobileTelemetryLimiter,
};
