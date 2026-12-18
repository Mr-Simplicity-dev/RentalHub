const requirePaymentEmail = require('../config/utils/paymentEmail');
// ====================== IMPORTS ======================
const axios = require("axios");
const db = require('../config/middleware/database');
const { validationResult } = require("express-validator");
const { getFrontendUrl } = require('../config/utils/frontendUrl');
const { getLocationPricingQuote } = require('../config/utils/locationPricing');
const { canCompleteFromSuccessWebhook } = require('../config/utils/paymentState');

// Per-user quota for paid account-name lookups (see verifyBankAccount)
const accountLookupQuota = new Map();
const {
  LAWYER_DIRECTORY_UNLOCK_PRICE_NGN,
  ensureLawyerDirectoryUnlockSchema,
  getLawyerDirectoryUnlockStatus: readLawyerDirectoryUnlockStatus,
} = require('../config/utils/lawyerDirectoryAccess');
const {
  buildLocationPaymentPayload,
  createTenantLocationAccessPayment,
  ensureTenantLocationAccessSchema,
  getTenantLocationAccessPaymentByReference,
  grantTenantLocationAccess,
  resolveTenantPropertyLocationAccess,
} = require('../config/utils/tenantLocationAccess');
const {
  ensureSubscriptionCreditSchema,
  getSubscriptionCreditBalance,
  debitSubscriptionBalance,
} = require('../services/subscriptionCreditService');
const commissionService = require('../services/commissionService');
const AgentWithdrawalService = require('../services/agentWithdrawalService');
const {
  sendReceiptForPayment,
  sendAdminPayoutReceipt,
  sendUserPayoutReceipt,
} = require('../config/utils/paymentReceipt');
const {
  ensureWalletLedgerSchema: ensureSharedWalletLedgerSchema,
  creditWallet,
  creditLandlordRentPayment,
  releaseWalletReservation,
  settleWalletPayout,
} = require('../services/walletLedgerService');
const {
  amountMatchesStoredPayment,
  verifyPaystackSignature,
} = require('../config/utils/paystackWebhookSecurity');
const { buildReference, matchesPrefix } = require('../config/utils/referenceGenerator');
const {
  FEATURED_LISTING_PLAN_ID,
  FEATURED_LISTING_PLAN,
  normalizeFeaturedFlag,
  applyListingPlanToProperty,
} = require('../config/utils/featuredListing');
const logger = require('../config/utils/logger');
const { sendSMS } = require('../config/utils/smsService');
const { sendEmail } = require('../config/utils/mailer');
const { createNotification } = require('../config/utils/notificationService');

// ====================== PAYSTACK CONFIG ======================
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
const PAYSTACK_BASE_URL = "https://api.paystack.co";
const PROPERTY_UNLOCK_PRICE_NGN = Number(process.env.PROPERTY_UNLOCK_PRICE_NGN || 1000);
const FRONTEND_URL = getFrontendUrl();
const MONTHLY_SUBSCRIPTION_DURATION_DAYS = 30;
const MONTHLY_SUBSCRIPTION_BASE_AMOUNT_NGN = 200;
const TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_BASE_AMOUNT_NGN = 5000;
const TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_TARGET = 'tenant_multiple_property_subscription';
const TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_PAYMENT_TYPE = 'tenant_multiple_property_subscription';
const PROPERTY_INSPECTION_FEE_NGN = Number(process.env.PROPERTY_INSPECTION_FEE_NGN || 10000);
const SUBSCRIPTION_PRICING_TARGETS = {
  tenant: 'tenant_monthly_subscription',
  landlord: 'landlord_monthly_subscription',
};
const SUBSCRIPTION_PAYMENT_TYPES = {
  tenant: 'tenant_subscription',
  landlord: 'landlord_subscription',
};

let propertyUnlockSchemaReady = false;
let propertyInspectionSchemaReady = false;
let walletLedgerSchemaReady = false;
let internalSubscriptionSchemaReady = false;
let bankCache = {
  data: null,
  fetchedAt: 0,
};
const BANK_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const ensurePropertyUnlockSchema = async () => {
  if (propertyUnlockSchemaReady) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS tenant_property_unlocks (
      id SERIAL PRIMARY KEY,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
      transaction_reference VARCHAR(120),
      unlocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (tenant_id, property_id)
    );

    CREATE INDEX IF NOT EXISTS idx_tenant_property_unlocks_tenant
    ON tenant_property_unlocks(tenant_id);

    CREATE INDEX IF NOT EXISTS idx_tenant_property_unlocks_property
    ON tenant_property_unlocks(property_id);
  `);

  propertyUnlockSchemaReady = true;
};

const ensureWalletLedgerSchema = async () => {
  if (walletLedgerSchemaReady) return;

  await ensureSharedWalletLedgerSchema();

  walletLedgerSchemaReady = true;
};

const ensurePropertyInspectionSchema = async () => {
  if (propertyInspectionSchemaReady) return;

  await db.query(`
    DO $$
    DECLARE
      existing_check_name TEXT;
    BEGIN
      SELECT c.conname
        INTO existing_check_name
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = 'payments'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%payment_type%';

      IF existing_check_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE payments DROP CONSTRAINT %I', existing_check_name);
      END IF;
    END $$;

    ALTER TABLE payments
      ADD CONSTRAINT payments_payment_type_check
      CHECK (
        payment_type IN (
          'tenant_subscription',
          'tenant_multiple_property_subscription',
          'landlord_subscription',
          'landlord_listing',
          'rent_payment',
          'property_unlock',
          'property_inspection_fee',
          'general_platform_fee',
          'registration_fee',
          'wallet_funding',
          'tenant_property_alert',
          'tenant_location_access',
          'evidence_verification',
          'lawyer_directory_unlock',
          'lawyer_access_fee',
          'agent_access_fee',
          'transportation_booking'
        )
      );

    CREATE TABLE IF NOT EXISTS property_inspection_requests (
      id SERIAL PRIMARY KEY,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
      amount NUMERIC(12,2) NOT NULL DEFAULT 10000,
      status VARCHAR(30) NOT NULL DEFAULT 'pending_payment',
      tenant_note TEXT,
      inspection_summary TEXT,
      assigned_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      paid_at TIMESTAMP,
      completed_at TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT property_inspection_requests_status_check
        CHECK (status IN ('pending_payment', 'paid', 'assigned', 'inspecting', 'completed', 'cancelled'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_property_inspection_requests_application
      ON property_inspection_requests(application_id);

    CREATE INDEX IF NOT EXISTS idx_property_inspection_requests_tenant
      ON property_inspection_requests(tenant_id, status, requested_at DESC);

    CREATE INDEX IF NOT EXISTS idx_property_inspection_requests_property
      ON property_inspection_requests(property_id);
  `);

  propertyInspectionSchemaReady = true;
};

const ensureInternalSubscriptionSchema = async () => {
  if (internalSubscriptionSchemaReady) return;

  await ensureWalletLedgerSchema();
  await ensureSubscriptionCreditSchema();

  await db.query(`
    ALTER TABLE payments
      DROP CONSTRAINT IF EXISTS payments_payment_type_check;

    ALTER TABLE payments
      ADD CONSTRAINT payments_payment_type_check
      CHECK (
        payment_type IN (
          'tenant_subscription',
          'tenant_multiple_property_subscription',
          'landlord_subscription',
          'landlord_listing',
          'rent_payment',
          'property_unlock',
          'property_inspection_fee',
          'general_platform_fee',
          'registration_fee',
          'wallet_funding',
          'tenant_property_alert',
          'tenant_location_access',
          'evidence_verification',
          'lawyer_directory_unlock',
          'lawyer_access_fee',
          'agent_access_fee',
          'transportation_booking'
        )
      );

    DO $$
    BEGIN
      IF to_regclass('public.admin_commissions') IS NOT NULL THEN
        ALTER TABLE admin_commissions
          DROP CONSTRAINT IF EXISTS admin_commissions_source_check;

        ALTER TABLE admin_commissions
          ADD CONSTRAINT admin_commissions_source_check
          CHECK (
            source IN (
              'rent_payment',
              'tenant_subscription',
              'tenant_multiple_property_subscription',
              'landlord_subscription',
              'landlord_listing',
              'wallet_funding',
              'property_unlock',
              'withdrawal_fee',
              'performance_bonus',
              'lawyer_access_fee',
              'agent_access_fee'
            )
          );
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS landlord_rent_deductions (
      id SERIAL PRIMARY KEY,
      landlord_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
      amount NUMERIC(12,2) NOT NULL,
      deduction_type VARCHAR(40) NOT NULL DEFAULT 'subscription',
      description TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT chk_landlord_rent_deduction_type
        CHECK (
          deduction_type IN (
            'subscription',
            'property_fee',
            'annual_listing_renewal',
            'monthly_maintenance'
          )
        )
    );

    CREATE INDEX IF NOT EXISTS idx_landlord_rent_deductions_landlord
      ON landlord_rent_deductions(landlord_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS tenant_multiple_property_subscriptions (
      id SERIAL PRIMARY KEY,
      tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE UNIQUE,
      payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
      transaction_reference VARCHAR(120),
      amount NUMERIC(12,2) NOT NULL DEFAULT 5000,
      activated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_tenant_multiple_property_subscriptions_active
      ON tenant_multiple_property_subscriptions(tenant_id, expires_at);
  `);

  internalSubscriptionSchemaReady = true;
};

const fetchBanksFromPaystack = async (forceRefresh = false) => {
  if (!PAYSTACK_SECRET_KEY) {
    throw new Error('Payment service is not configured');
  }

  const now = Date.now();
  if (
    !forceRefresh &&
    Array.isArray(bankCache.data) &&
    now - bankCache.fetchedAt < BANK_CACHE_TTL_MS
  ) {
    return bankCache.data;
  }

  const response = await axios.get(`${PAYSTACK_BASE_URL}/bank`, {
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
  });

  bankCache = {
    data: response.data?.data || [],
    fetchedAt: now,
  };

  return bankCache.data;
};


// =====================================================
//               SUBSCRIPTION PLANS
// =====================================================

const LISTING_PLANS = [
  {
    id: "single_listing_30",
    name: "Single Listing - 30 Days",
    duration_days: 30,
    price: 2000,
    listings_count: 1,
    featured: false
  },
  {
    id: "single_listing_60",
    name: "Single Listing - 60 Days",
    duration_days: 60,
    price: 3500,
    listings_count: 1,
    featured: false
  },
  FEATURED_LISTING_PLAN,
  {
    id: "multi_listing_monthly",
    name: "Multiple Listings - 30 Days",
    duration_days: 30,
    price: 10000,
    listings_count: 5,
    featured: false
  },
  {
    id: "unlimited_monthly",
    name: "Unlimited Listings - 30 Days",
    duration_days: 30,
    price: 20000,
    listings_count: -1,
    featured: false
  }
];

const getMonthlySubscriptionTarget = (userType) => {
  const target = SUBSCRIPTION_PRICING_TARGETS[userType];

  if (!target) {
    const error = new Error('Monthly subscriptions are only available to tenants and landlords');
    error.statusCode = 403;
    throw error;
  }

  return target;
};

const getMonthlySubscriptionPaymentType = (userType) => {
  const paymentType = SUBSCRIPTION_PAYMENT_TYPES[userType];

  if (!paymentType) {
    const error = new Error('Monthly subscriptions are only available to tenants and landlords');
    error.statusCode = 403;
    throw error;
  }

  return paymentType;
};

const resolveSubscriptionLocationForUser = async ({
  userId,
  userType,
  stateId,
  lgaName,
}) => {
  if (stateId) {
    return {
      stateId,
      lgaName: lgaName || null,
      source: 'selected',
    };
  }

  const userResult = await db.query(
    `SELECT preferred_state_id, preferred_lga_name
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [userId]
  );
  const user = userResult.rows[0] || {};

  if (user.preferred_state_id) {
    return {
      stateId: user.preferred_state_id,
      lgaName: user.preferred_lga_name || null,
      source: 'profile',
    };
  }

  if (userType === 'landlord') {
    const propertyLocationResult = await db.query(
      `SELECT state_id, lga_name
       FROM properties
       WHERE landlord_id = $1
         AND state_id IS NOT NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId]
    );

    const propertyLocation = propertyLocationResult.rows[0];

    if (propertyLocation?.state_id) {
      return {
        stateId: propertyLocation.state_id,
        lgaName: propertyLocation.lga_name || null,
        source: 'latest_property',
      };
    }
  }

  return {
    stateId: null,
    lgaName: null,
    source: 'base',
  };
};

const buildMonthlySubscriptionQuote = async ({
  userId,
  userType,
  stateId = null,
  lgaName = null,
}) => {
  const target = getMonthlySubscriptionTarget(userType);
  const location = await resolveSubscriptionLocationForUser({
    userId,
    userType,
    stateId,
    lgaName,
  });

  const quote = await getLocationPricingQuote({
    appliesTo: target,
    stateId: location.stateId,
    lgaName: location.lgaName,
  });

  return {
    ...quote,
    amount: Math.max(
      MONTHLY_SUBSCRIPTION_BASE_AMOUNT_NGN,
      Number(quote.amount || MONTHLY_SUBSCRIPTION_BASE_AMOUNT_NGN)
    ),
    base_amount: MONTHLY_SUBSCRIPTION_BASE_AMOUNT_NGN,
    pricing_target: target,
    duration_days: MONTHLY_SUBSCRIPTION_DURATION_DAYS,
    location_source: location.source,
    state_id: location.stateId,
    lga_name: location.lgaName,
  };
};

const buildTenantMultiplePropertySubscriptionQuote = async ({ userId }) => {
  const location = await resolveSubscriptionLocationForUser({
    userId,
    userType: 'tenant',
    stateId: null,
    lgaName: null,
  });

  const quote = await getLocationPricingQuote({
    appliesTo: TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_TARGET,
    stateId: location.stateId,
    lgaName: location.lgaName,
  });

  return {
    ...quote,
    amount: Math.max(
      TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_BASE_AMOUNT_NGN,
      Number(quote.amount || TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_BASE_AMOUNT_NGN)
    ),
    base_amount: TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_BASE_AMOUNT_NGN,
    pricing_target: TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_TARGET,
    duration_days: MONTHLY_SUBSCRIPTION_DURATION_DAYS,
    location_source: location.source,
    state_id: location.stateId,
    lga_name: location.lgaName,
  };
};

const getActiveTenantMultiplePropertySubscription = async (tenantId, executor = db) => {
  await ensureInternalSubscriptionSchema();

  const result = await executor.query(
    `SELECT id, tenant_id, payment_id, transaction_reference, amount, activated_at, expires_at
     FROM tenant_multiple_property_subscriptions
     WHERE tenant_id = $1
       AND expires_at > CURRENT_TIMESTAMP
     LIMIT 1`,
    [tenantId]
  );

  return result.rows[0] || null;
};

const getTenantRentedPropertySummary = async (tenantId, targetPropertyId = null, executor = db) => {
  const result = await executor.query(
    `SELECT
       COUNT(DISTINCT property_id) FILTER (WHERE property_id IS NOT NULL) AS rented_properties_count,
       BOOL_OR(property_id = $2::int) AS already_rented_target
     FROM payments
     WHERE user_id = $1
       AND payment_type = 'rent_payment'
       AND payment_status = 'completed'`,
    [tenantId, targetPropertyId]
  );

  const row = result.rows[0] || {};

  return {
    rented_properties_count: Number(row.rented_properties_count || 0),
    already_rented_target: row.already_rented_target === true,
  };
};

const resolveTenantMultiplePropertyRequirement = async ({
  tenantId,
  propertyId,
  executor = db,
}) => {
  await ensureInternalSubscriptionSchema();

  const summary = await getTenantRentedPropertySummary(tenantId, propertyId, executor);

  if (summary.rented_properties_count < 1 || summary.already_rented_target) {
    return {
      required: false,
      allowed: true,
      ...summary,
      subscription: null,
    };
  }

  const subscription = await getActiveTenantMultiplePropertySubscription(tenantId, executor);

  return {
    required: !subscription,
    allowed: Boolean(subscription),
    ...summary,
    subscription,
  };
};

const getTenantRentSavingsBalance = async (userId, executor = db) => {
  try {
    const result = await executor.query(
      `SELECT COALESCE(SUM(total_saved), 0) AS balance
       FROM rent_savings_plans
       WHERE tenant_id = $1
         AND status = 'active'
         AND is_active = TRUE`,
      [userId]
    );

    return Number(result.rows[0]?.balance || 0);
  } catch (error) {
    if (error.code === '42P01') {
      return 0;
    }

    throw error;
  }
};

const deductTenantRentSavings = async ({
  executor,
  userId,
  amount,
}) => {
  const amountToDeduct = Number(amount || 0);

  if (amountToDeduct <= 0) {
    return { deducted: 0, deductions: [] };
  }

  let plansResult;

  try {
    plansResult = await executor.query(
      `SELECT id, total_saved
       FROM rent_savings_plans
       WHERE tenant_id = $1
         AND status = 'active'
         AND is_active = TRUE
         AND total_saved > 0
       ORDER BY rent_due_date ASC, id ASC
       FOR UPDATE`,
      [userId]
    );
  } catch (error) {
    if (error.code === '42P01') {
      return { deducted: 0, insufficient: true, available: 0, deductions: [] };
    }

    throw error;
  }

  const totalAvailable = plansResult.rows.reduce(
    (sum, plan) => sum + Number(plan.total_saved || 0),
    0
  );

  if (totalAvailable < amountToDeduct) {
    return { deducted: 0, insufficient: true, available: totalAvailable, deductions: [] };
  }

  let remaining = amountToDeduct;
  const deductions = [];

  for (const plan of plansResult.rows) {
    if (remaining <= 0) break;

    const planBalance = Number(plan.total_saved || 0);
    const deduction = Math.min(planBalance, remaining);

    if (deduction <= 0) continue;

    await executor.query(
      `UPDATE rent_savings_plans
       SET total_saved = total_saved - $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [plan.id, deduction]
    );

    deductions.push({ plan_id: plan.id, amount: deduction });
    remaining = Math.round((remaining - deduction) * 100) / 100;
  }

  return {
    deducted: amountToDeduct,
    deductions,
  };
};

const getLandlordRentFundingBalance = async (landlordId, executor = db) => {
  const clearedResult = await executor.query(
    `SELECT COALESCE(SUM(p.amount), 0) AS cleared_amount
     FROM payments p
     JOIN properties prop ON p.property_id = prop.id
     WHERE prop.landlord_id = $1
       AND p.payment_type = 'rent_payment'
       AND p.payment_status = 'completed'
       AND p.completed_at < NOW() - INTERVAL '20 days'
       AND NOT EXISTS (
         SELECT 1 FROM refund_requests rr
         WHERE rr.payment_id = p.id
           AND rr.status IN ('pending','approved')
       )`,
    [landlordId]
  );

  const withdrawnResult = await executor.query(
    `SELECT COALESCE(SUM(amount), 0) AS withdrawn_amount
     FROM withdrawal_requests
     WHERE user_id = $1
       AND status IN ('approved','processed')`,
    [landlordId]
  );

  const deductionResult = await executor.query(
    `SELECT COALESCE(SUM(amount), 0) AS deducted_amount
     FROM landlord_rent_deductions
     WHERE landlord_id = $1`,
    [landlordId]
  );

  return Math.max(
    0,
    Number(clearedResult.rows[0]?.cleared_amount || 0) -
      Number(withdrawnResult.rows[0]?.withdrawn_amount || 0) -
      Number(deductionResult.rows[0]?.deducted_amount || 0)
  );
};

const buildSubscriptionFundingSnapshot = async ({
  userId,
  userType,
  amount,
}) => {
  const subscriptionCreditBalance = await getSubscriptionCreditBalance(userId);
  const walletResult = await db.query(
    `SELECT balance FROM wallets WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  const walletBalance = walletResult.rows.length
    ? Number(walletResult.rows[0].balance || 0)
    : 0;

  const rentSavingsBalance =
    userType === 'tenant' ? await getTenantRentSavingsBalance(userId) : 0;
  const landlordRentBalance =
    userType === 'landlord' ? await getLandlordRentFundingBalance(userId) : 0;

  return {
    amount_required: Number(amount || 0),
    subscription_credit_balance: subscriptionCreditBalance,
    wallet_balance: userType === 'tenant' ? walletBalance : 0,
    rent_savings_balance: rentSavingsBalance,
    landlord_rent_balance: landlordRentBalance,
    total_available:
      subscriptionCreditBalance +
      (userType === 'tenant' ? walletBalance + rentSavingsBalance : landlordRentBalance),
  };
};


// =====================================================
//              PUBLIC PLAN ENDPOINTS
// =====================================================

// Get subscription plans
exports.getSubscriptionPlans = (req, res) => {
  res.json({
    success: true,
    data: [
      {
        id: 'monthly_subscription',
        name: 'Monthly Subscription',
        duration_days: MONTHLY_SUBSCRIPTION_DURATION_DAYS,
        price: MONTHLY_SUBSCRIPTION_BASE_AMOUNT_NGN,
        minimum_price: MONTHLY_SUBSCRIPTION_BASE_AMOUNT_NGN,
        features: [
          'Monthly platform access',
          'Location-based pricing from Super Admin',
          'Paid from subscription credit and internal balances',
        ],
      },
      {
        id: 'tenant_multiple_property_subscription',
        name: 'Tenant Multiple Property Subscription',
        duration_days: MONTHLY_SUBSCRIPTION_DURATION_DAYS,
        price: TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_BASE_AMOUNT_NGN,
        minimum_price: TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_BASE_AMOUNT_NGN,
        features: [
          'Required before a tenant rents more than one property',
          'Amount is controlled from Super Admin pricing rules',
          'Paid from subscription credit and internal balances',
        ],
      },
    ],
  });
};

// Get listing plans
exports.getListingPlans = (req, res) => {
  res.json({
    success: true,
    data: LISTING_PLANS
  });
};


// =====================================================
//          TENANT SUBSCRIPTION PAYMENT
// =====================================================

exports.getSubscriptionQuote = async (req, res) => {
  try {
    await ensureInternalSubscriptionSchema();

    const userId = req.user.id;
    const userType = req.user.user_type;

    if (!['tenant', 'landlord'].includes(userType)) {
      return res.status(403).json({
        success: false,
        message: 'Monthly subscriptions are only available to tenants and landlords',
      });
    }

    const quote = await buildMonthlySubscriptionQuote({
      userId,
      userType,
    });
    const funding = await buildSubscriptionFundingSnapshot({
      userId,
      userType,
      amount: quote.amount,
    });
    const tenantMultiplePropertyQuote = userType === 'tenant'
      ? await buildTenantMultiplePropertySubscriptionQuote({ userId })
      : null;
    const tenantMultiplePropertyFunding = tenantMultiplePropertyQuote
      ? await buildSubscriptionFundingSnapshot({
          userId,
          userType,
          amount: tenantMultiplePropertyQuote.amount,
        })
      : null;
    const tenantMultiplePropertySubscription = userType === 'tenant'
      ? await getActiveTenantMultiplePropertySubscription(userId)
      : null;
    const tenantRentalSummary = userType === 'tenant'
      ? await getTenantRentedPropertySummary(userId)
      : null;

    res.json({
      success: true,
      data: {
        plan: {
          id: 'monthly_subscription',
          name: `${userType === 'tenant' ? 'Tenant' : 'Landlord'} Monthly Subscription`,
          duration_days: MONTHLY_SUBSCRIPTION_DURATION_DAYS,
        },
        quote,
        funding,
        multiple_property: userType === 'tenant'
          ? {
              plan: {
                id: 'tenant_multiple_property_subscription',
                name: 'Tenant Multiple Property Subscription',
                duration_days: MONTHLY_SUBSCRIPTION_DURATION_DAYS,
              },
              quote: tenantMultiplePropertyQuote,
              funding: tenantMultiplePropertyFunding,
              active: Boolean(tenantMultiplePropertySubscription),
              expires_at: tenantMultiplePropertySubscription?.expires_at || null,
              rented_properties_count: tenantRentalSummary?.rented_properties_count || 0,
            }
          : null,
      },
    });
  } catch (error) {
    req.logger.error('Subscription quote error:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to load subscription quote',
    });
  }
};

exports.initializeSubscription = async (req, res) => {
  const client = await db.connect();

  try {
    await ensureInternalSubscriptionSchema();

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const userId = req.user.id;
    const userType = req.user.user_type;
    const subscriptionType =
      req.body.subscription_type === 'multiple_property' ||
      req.body.plan_id === 'tenant_multiple_property_subscription'
        ? 'multiple_property'
        : 'monthly';

    if (!['tenant', 'landlord'].includes(userType)) {
      return res.status(403).json({
        success: false,
        message: 'Monthly subscriptions are only available to tenants and landlords',
      });
    }

    if (subscriptionType === 'multiple_property') {
      if (userType !== 'tenant') {
        return res.status(403).json({
          success: false,
          message: 'Multiple property subscription is only available to tenant accounts',
        });
      }

      const quote = await buildTenantMultiplePropertySubscriptionQuote({ userId });
      const amount = Number(
        quote.amount || TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_BASE_AMOUNT_NGN
      );
      const reference = buildReference('MULTI_PROP_SUB', userId, Date.now());

      await client.query('BEGIN');

      const userResult = await client.query(
        `SELECT id, email, full_name
         FROM users
         WHERE id = $1
         FOR UPDATE`,
        [userId]
      );
      const user = userResult.rows[0];

      if (!user) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      let remaining = amount;
      const fundingBreakdown = {
        subscription_credit: 0,
        wallet: 0,
        rent_savings: 0,
        rent_savings_deductions: [],
      };

      const creditDebit = await debitSubscriptionBalance({
        userId,
        amount: remaining,
        source: TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_PAYMENT_TYPE,
        reference,
        metadata: {
          payment_type: TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_PAYMENT_TYPE,
          pricing_target: quote.pricing_target,
        },
        executor: client,
      });

      fundingBreakdown.subscription_credit = creditDebit.debited;
      remaining = Math.round((remaining - creditDebit.debited) * 100) / 100;

      if (remaining > 0) {
        await client.query(
          `INSERT INTO wallets (user_id, balance)
           VALUES ($1, 0)
           ON CONFLICT (user_id) DO NOTHING`,
          [userId]
        );

        const walletResult = await client.query(
          `SELECT balance
           FROM wallets
           WHERE user_id = $1
           FOR UPDATE`,
          [userId]
        );
        const walletBalance = Number(walletResult.rows[0]?.balance || 0);
        const walletDebit = Math.min(walletBalance, remaining);

        if (walletDebit > 0) {
          await client.query(
            `UPDATE wallets
             SET balance = balance - $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = $1`,
            [userId, walletDebit]
          );

          fundingBreakdown.wallet = walletDebit;
          remaining = Math.round((remaining - walletDebit) * 100) / 100;
        }
      }

      if (remaining > 0) {
        const rentSavingsDebit = await deductTenantRentSavings({
          executor: client,
          userId,
          amount: remaining,
        });

        if (rentSavingsDebit.insufficient) {
          await client.query('ROLLBACK');
          return res.status(402).json({
            success: false,
            message: 'Insufficient subscription funding. Add wallet funds or rent savings before subscribing.',
            data: {
              amount_required: amount,
              amount_remaining: remaining,
              rent_savings_available: rentSavingsDebit.available,
              funding: await buildSubscriptionFundingSnapshot({ userId, userType, amount }),
            },
          });
        }

        fundingBreakdown.rent_savings = rentSavingsDebit.deducted;
        fundingBreakdown.rent_savings_deductions = rentSavingsDebit.deductions;
        remaining = Math.round((remaining - rentSavingsDebit.deducted) * 100) / 100;
      }

      if (remaining > 0) {
        await client.query('ROLLBACK');
        return res.status(402).json({
          success: false,
          message: 'Insufficient subscription funding.',
          data: {
            amount_required: amount,
            amount_remaining: remaining,
            funding: await buildSubscriptionFundingSnapshot({ userId, userType, amount }),
          },
        });
      }

      const paymentResult = await client.query(
        `INSERT INTO payments (
           user_id,
           payment_type,
           amount,
           currency,
           subscription_duration_days,
           payment_method,
           payment_status,
           transaction_reference,
           completed_at,
           gateway_response
         )
         VALUES ($1, $2, $3, 'NGN', $4, 'internal_balance', 'completed', $5, CURRENT_TIMESTAMP, $6)
         RETURNING id`,
        [
          userId,
          TENANT_MULTIPLE_PROPERTY_SUBSCRIPTION_PAYMENT_TYPE,
          amount,
          MONTHLY_SUBSCRIPTION_DURATION_DAYS,
          reference,
          JSON.stringify({
            funding_source: 'internal',
            funding_breakdown: fundingBreakdown,
            quote,
            full_name: user.full_name,
            email: user.email,
          }),
        ]
      );

      const paymentId = paymentResult.rows[0].id;

      const currentSubscriptionResult = await client.query(
        `SELECT expires_at
         FROM tenant_multiple_property_subscriptions
         WHERE tenant_id = $1
         FOR UPDATE`,
        [userId]
      );
      const currentExpiry = currentSubscriptionResult.rows[0]?.expires_at
        ? new Date(currentSubscriptionResult.rows[0].expires_at)
        : null;
      const startDate =
        currentExpiry && currentExpiry > new Date() ? currentExpiry : new Date();
      const expiryDate = new Date(startDate);
      expiryDate.setDate(expiryDate.getDate() + MONTHLY_SUBSCRIPTION_DURATION_DAYS);

      await client.query(
        `INSERT INTO tenant_multiple_property_subscriptions (
           tenant_id, payment_id, transaction_reference, amount, activated_at, expires_at
         )
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, $5)
         ON CONFLICT (tenant_id)
         DO UPDATE SET
           payment_id = EXCLUDED.payment_id,
           transaction_reference = EXCLUDED.transaction_reference,
           amount = EXCLUDED.amount,
           activated_at = CURRENT_TIMESTAMP,
           expires_at = EXCLUDED.expires_at,
           updated_at = CURRENT_TIMESTAMP`,
        [userId, paymentId, reference, amount, expiryDate]
      );

      await client.query('COMMIT');

      await commissionService.processPaymentCommission(paymentId);

      return res.json({
        success: true,
        message: 'Multiple property subscription activated successfully',
        data: {
          payment_id: paymentId,
          reference,
          amount_paid: amount,
          funding_breakdown: fundingBreakdown,
          multiple_property_subscription_expires_at: expiryDate,
        },
      });
    }

    const quote = await buildMonthlySubscriptionQuote({
      userId,
      userType,
    });
    const amount = Number(quote.amount || MONTHLY_SUBSCRIPTION_BASE_AMOUNT_NGN);
    const paymentType = getMonthlySubscriptionPaymentType(userType);
    const reference = buildReference('SUB_INTERNAL', userId, Date.now());

    await client.query('BEGIN');

    const userResult = await client.query(
      `SELECT id, email, full_name, subscription_expires_at
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [userId]
    );
    const user = userResult.rows[0];

    if (!user) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    let remaining = amount;
    const fundingBreakdown = {
      subscription_credit: 0,
      wallet: 0,
      rent_savings: 0,
      landlord_rent: 0,
      rent_savings_deductions: [],
    };

    const creditDebit = await debitSubscriptionBalance({
      userId,
      amount: remaining,
      source: 'monthly_subscription',
      reference,
      metadata: {
        payment_type: paymentType,
        pricing_target: quote.pricing_target,
      },
      executor: client,
    });

    fundingBreakdown.subscription_credit = creditDebit.debited;
    remaining = Math.round((remaining - creditDebit.debited) * 100) / 100;

    if (userType === 'tenant' && remaining > 0) {
      await client.query(
        `INSERT INTO wallets (user_id, balance)
         VALUES ($1, 0)
         ON CONFLICT (user_id) DO NOTHING`,
        [userId]
      );

      const walletResult = await client.query(
        `SELECT balance
         FROM wallets
         WHERE user_id = $1
         FOR UPDATE`,
        [userId]
      );
      const walletBalance = Number(walletResult.rows[0]?.balance || 0);
      const walletDebit = Math.min(walletBalance, remaining);

      if (walletDebit > 0) {
        await client.query(
          `UPDATE wallets
           SET balance = balance - $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $1`,
          [userId, walletDebit]
        );

        fundingBreakdown.wallet = walletDebit;
        remaining = Math.round((remaining - walletDebit) * 100) / 100;
      }

      if (remaining > 0) {
        const rentSavingsDebit = await deductTenantRentSavings({
          executor: client,
          userId,
          amount: remaining,
        });

        if (rentSavingsDebit.insufficient) {
          await client.query('ROLLBACK');
          return res.status(402).json({
            success: false,
            message: 'Insufficient subscription funding. Add wallet funds or rent savings before subscribing.',
            data: {
              amount_required: amount,
              amount_remaining: remaining,
              rent_savings_available: rentSavingsDebit.available,
              funding: await buildSubscriptionFundingSnapshot({ userId, userType, amount }),
            },
          });
        }

        fundingBreakdown.rent_savings = rentSavingsDebit.deducted;
        fundingBreakdown.rent_savings_deductions = rentSavingsDebit.deductions;
        remaining = Math.round((remaining - rentSavingsDebit.deducted) * 100) / 100;
      }
    }

    if (userType === 'landlord' && remaining > 0) {
      const landlordRentAvailable = await getLandlordRentFundingBalance(userId, client);

      if (landlordRentAvailable < remaining) {
        await client.query('ROLLBACK');
        return res.status(402).json({
          success: false,
          message: 'Insufficient cleared rent balance for landlord subscription.',
          data: {
            amount_required: amount,
            amount_remaining: remaining,
            landlord_rent_available: landlordRentAvailable,
            funding: await buildSubscriptionFundingSnapshot({ userId, userType, amount }),
          },
        });
      }

      fundingBreakdown.landlord_rent = remaining;
      remaining = 0;
    }

    if (remaining > 0) {
      await client.query('ROLLBACK');
      return res.status(402).json({
        success: false,
        message: 'Insufficient subscription funding.',
        data: {
          amount_required: amount,
          amount_remaining: remaining,
          funding: await buildSubscriptionFundingSnapshot({ userId, userType, amount }),
        },
      });
    }

    const paymentResult = await client.query(
      `INSERT INTO payments (
         user_id,
         payment_type,
         amount,
         currency,
         subscription_duration_days,
         payment_method,
         payment_status,
         transaction_reference,
         completed_at,
         gateway_response
       )
       VALUES ($1, $2, $3, 'NGN', $4, 'internal_balance', 'completed', $5, CURRENT_TIMESTAMP, $6)
       RETURNING id`,
      [
        userId,
        paymentType,
        amount,
        MONTHLY_SUBSCRIPTION_DURATION_DAYS,
        reference,
        JSON.stringify({
          funding_source: 'internal',
          funding_breakdown: fundingBreakdown,
          quote,
          full_name: user.full_name,
          email: user.email,
        }),
      ]
    );

    const paymentId = paymentResult.rows[0].id;

    if (userType === 'landlord' && fundingBreakdown.landlord_rent > 0) {
      await client.query(
        `INSERT INTO landlord_rent_deductions (
           landlord_id, payment_id, amount, deduction_type, description
         )
         VALUES ($1, $2, $3, 'subscription', $4)`,
        [
          userId,
          paymentId,
          fundingBreakdown.landlord_rent,
          `Monthly subscription ${reference}`,
        ]
      );
    }

    const currentExpiry = user.subscription_expires_at
      ? new Date(user.subscription_expires_at)
      : null;
    const startDate =
      currentExpiry && currentExpiry > new Date() ? currentExpiry : new Date();
    const expiryDate = new Date(startDate);
    expiryDate.setDate(expiryDate.getDate() + MONTHLY_SUBSCRIPTION_DURATION_DAYS);

    await client.query(
      `UPDATE users
       SET subscription_active = TRUE,
           subscription_expires_at = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [expiryDate, userId]
    );

    await client.query('COMMIT');

    if ([
      'tenant_subscription',
      'tenant_multiple_property_subscription',
      'landlord_subscription',
    ].includes(paymentType)) {
      await commissionService.processPaymentCommission(paymentId);
    }

    return res.json({
      success: true,
      message: 'Monthly subscription activated successfully',
      data: {
        payment_id: paymentId,
        reference,
        amount_paid: amount,
        funding_breakdown: fundingBreakdown,
        subscription_expires_at: expiryDate,
      },
    });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors when the transaction was not started or already closed.
    }

    req.logger.error("Subscription initialization error:", error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to initialize subscription payment",
      error: error.message
    });
  } finally {
    client.release();
  }
};

// Verify Subscription Payment
exports.verifySubscription = async (req, res) => {
  try {
    const { reference } = req.params;
    const userId = req.user.id;

    // Verify with Paystack
    const paystackResponse = await axios.get(
      `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
      {
        headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` }
      }
    );

    const transaction = paystackResponse.data.data;

    if (transaction.status !== "success") {
      return res.status(400).json({
        success: false,
        message: "Payment verification failed",
        status: transaction.status
      });
    }

    // Get payment record — MUST belong to the authenticated user
    const paymentResult = await db.query(
      "SELECT * FROM payments WHERE transaction_reference = $1 AND user_id = $2",
      [reference, userId]
    );

    if (paymentResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found"
      });
    }

    const payment = paymentResult.rows[0];

    if (!['tenant_subscription', 'landlord_subscription', 'tenant_multiple_property_subscription'].includes(payment.payment_type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid subscription payment reference"
      });
    }

    // Amount cross-check: Paystack returns kobo, payment.amount is NGN
    if (Math.round(Number(payment.amount) * 100) !== transaction.amount) {
      return res.status(400).json({
        success: false,
        message: "Payment amount does not match the recorded amount"
      });
    }

    if (payment.payment_status === 'completed') {
      return res.json({
        success: true,
        message: "Subscription already active",
        data: {
          amount_paid: transaction.amount / 100
        }
      });
    }

    // Update payment status
    await db.query(
      `UPDATE payments 
       SET payment_status = 'completed',
           completed_at = CURRENT_TIMESTAMP,
           gateway_response = $1,
           payment_channel = $3
       WHERE id = $2 AND payment_status = 'pending'`,
      [JSON.stringify(transaction), payment.id, transaction.channel]
    );

    // Update user subscription
    const expiryDate = new Date();
    expiryDate.setDate(expiryDate.getDate() + (payment.subscription_duration_days || 30));

    await db.query(
      `UPDATE users 
       SET subscription_active = TRUE,
           subscription_expires_at = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [expiryDate, userId]
    );
    // Calculate commission for subscription
    await commissionService.processPaymentCommission(payment.id);

    res.json({
      success: true,
      message: "Subscription activated successfully!",
      data: {
        subscription_expires_at: expiryDate,
        amount_paid: transaction.amount / 100
      }
    });
  } catch (error) {
    req.logger.error("Subscription verification error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to verify subscription payment"
    });
  }
};


// =====================================================
//             GET SUBSCRIPTION STATUS
// =====================================================

exports.getSubscriptionStatus = async (req, res) => {
  try {
    await ensureInternalSubscriptionSchema();

    const userId = req.user.id;
    const userType = req.user.user_type;

    const result = await db.query(
      `SELECT subscription_active, subscription_expires_at 
       FROM users WHERE id = $1`,
      [userId]
    );

    const user = result.rows[0];
    const quote = ['tenant', 'landlord'].includes(userType)
      ? await buildMonthlySubscriptionQuote({
          userId,
          userType,
        })
      : null;
    const funding = quote
      ? await buildSubscriptionFundingSnapshot({
          userId,
          userType,
          amount: quote.amount,
        })
      : null;
    const now = new Date();
    const isActive =
      user.subscription_active &&
      user.subscription_expires_at &&
      new Date(user.subscription_expires_at) > now;
    const multiplePropertySubscription = userType === 'tenant'
      ? await getActiveTenantMultiplePropertySubscription(userId)
      : null;
    const multiplePropertyQuote = userType === 'tenant'
      ? await buildTenantMultiplePropertySubscriptionQuote({ userId })
      : null;

    res.json({
      success: true,
      data: {
        active: isActive,
        expires_at: user.subscription_expires_at,
        quote,
        funding,
        days_remaining: isActive
          ? Math.ceil(
              (new Date(user.subscription_expires_at) - now) /
                (1000 * 60 * 60 * 24)
            )
          : 0,
        multiple_property: userType === 'tenant'
          ? {
              active: Boolean(multiplePropertySubscription),
              expires_at: multiplePropertySubscription?.expires_at || null,
              quote: multiplePropertyQuote,
            }
          : null,
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to get subscription status"
    });
  }
};

// =====================================================
//          TENANT PROPERTY UNLOCK PAYMENT
// =====================================================

exports.initializePropertyUnlock = async (req, res) => {
  try {
    await ensurePropertyUnlockSchema();

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const userId = req.user.id;
    const { property_id, payment_method } = req.body;

    const propertyResult = await db.query(
      `SELECT id, title
       FROM properties
       WHERE id = $1
         AND is_available = TRUE
         AND is_verified = TRUE`,
      [property_id]
    );

    if (!propertyResult.rows.length) {
      return res.status(404).json({
        success: false,
        message: "Property not found or unavailable",
      });
    }

    const existingUnlock = await db.query(
      `SELECT id, unlocked_at
       FROM tenant_property_unlocks
       WHERE tenant_id = $1 AND property_id = $2`,
      [userId, property_id]
    );

    if (existingUnlock.rows.length) {
      return res.json({
        success: true,
        message: "Property already unlocked for this tenant",
        data: {
          already_unlocked: true,
          property_id,
          unlocked_at: existingUnlock.rows[0].unlocked_at,
        },
      });
    }

    const userResult = await db.query(
      "SELECT email, full_name FROM users WHERE id = $1",
      [userId]
    );
    const user = userResult.rows[0];

    const paymentResult = await db.query(
      `INSERT INTO payments (
         user_id, payment_type, amount, currency,
         property_id, payment_method, payment_status
       )
       VALUES ($1, 'property_unlock', $2, 'NGN', $3, $4, 'pending')
       RETURNING id`,
      [userId, PROPERTY_UNLOCK_PRICE_NGN, property_id, payment_method]
    );
    const paymentId = paymentResult.rows[0].id;

    if (payment_method === "paystack") {
      const paystackResponse = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,
        {
          email: requirePaymentEmail(user.email),
          amount: PROPERTY_UNLOCK_PRICE_NGN * 100,
          reference: buildReference('UNLOCK', paymentId, Date.now()),
          callback_url: `${FRONTEND_URL}/properties/${property_id}`,
          metadata: {
            payment_id: paymentId,
            user_id: userId,
            property_id,
            payment_type: "property_unlock",
            full_name: user.full_name,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
            "Content-Type": "application/json",
          },
        }
      );

      await db.query(
        "UPDATE payments SET transaction_reference = $1 WHERE id = $2",
        [paystackResponse.data.data.reference, paymentId]
      );

      return res.json({
        success: true,
        message: "Property unlock payment initialized",
        data: {
          payment_id: paymentId,
          property_id,
          amount: PROPERTY_UNLOCK_PRICE_NGN,
          authorization_url: paystackResponse.data.data.authorization_url,
          access_code: paystackResponse.data.data.access_code,
          reference: paystackResponse.data.data.reference,
        },
      });
    }

    if (payment_method === "bank_transfer") {
      const bankTransferService = require('./bankTransferService');
      try {
        await bankTransferService.ensureSchema();
        const accounts = await bankTransferService.listActiveAccounts ? bankTransferService.listActiveAccounts() : [];
        if (!Array.isArray(accounts) || accounts.length === 0) {
          return res.status(503).json({
            success: false,
            message: "Bank transfer is currently unavailable for this payment type",
          });
        }
        const reference = buildReference('UNLOCK', paymentId, Date.now());
        await db.query(
          "UPDATE payments SET transaction_reference = $1 WHERE id = $2",
          [reference, paymentId]
        );
        return res.json({
          success: true,
          message: "Please transfer to unlock this property",
          data: {
            payment_id: paymentId,
            property_id,
            amount: PROPERTY_UNLOCK_PRICE_NGN,
            reference,
            accounts: accounts.map(a => ({
              id: a.id,
              bank_name: a.bank_name,
              account_name: a.account_name,
              account_number: a.account_number,
              sort_code: a.sort_code,
              instructions: a.instructions,
            })),
          },
        });
      } catch (e) {
        logger.error('Bank transfer accounts lookup failed for property unlock', e);
        return res.status(503).json({
          success: false,
          message: "Bank transfer is currently unavailable for this payment type",
        });
      }
    }

    return res.status(400).json({
      success: false,
      message: "Unsupported payment method",
    });
  } catch (error) {
    req.logger.error("Property unlock initialization error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to initialize property unlock payment",
      error: error.message,
    });
  }
};

exports.verifyPropertyUnlock = async (req, res) => {
  try {
    await ensurePropertyUnlockSchema();

    const { reference } = req.params;
    const userId = req.user.id;

    const paymentResult = await db.query(
      `SELECT *
       FROM payments
       WHERE transaction_reference = $1
         AND user_id = $2
         AND payment_type = 'property_unlock'`,
      [reference, userId]
    );

    if (!paymentResult.rows.length) {
      return res.status(404).json({
        success: false,
        message: "Property unlock payment not found",
      });
    }

    const payment = paymentResult.rows[0];

    if (payment.payment_status === 'refunded') {
      return res.status(409).json({
        success: false,
        message: "Refunded property unlock payments cannot be re-verified",
      });
    }

    if (payment.payment_status !== "completed") {
      const paystackResponse = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
        {
          headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` },
        }
      );

      const transaction = paystackResponse.data.data;
      if (transaction.status !== "success") {
        return res.status(400).json({
          success: false,
          message: "Payment verification failed",
          status: transaction.status,
        });
      }

      await db.query(
        `UPDATE payments
         SET payment_status = 'completed',
             completed_at = CURRENT_TIMESTAMP,
             gateway_response = $1,
           payment_channel = $3
         WHERE id = $2`,
        [JSON.stringify(transaction), payment.id, transaction.channel]
      );
    }

    await db.query(
      `INSERT INTO tenant_property_unlocks (
         tenant_id, property_id, payment_id, transaction_reference
       )
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, property_id)
       DO UPDATE SET
         payment_id = EXCLUDED.payment_id,
         transaction_reference = EXCLUDED.transaction_reference,
         unlocked_at = CURRENT_TIMESTAMP`,
      [userId, payment.property_id, payment.id, reference]
    );

    // Calculate commission for property unlock
    await commissionService.processPaymentCommission(payment.id); // ADD THIS LINE


    res.json({
      success: true,
      message: "Property unlocked successfully",
      data: {
        property_id: payment.property_id,
        reference,
      },
    });
  } catch (error) {
    req.logger.error("Property unlock verification error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to verify property unlock payment",
    });
  }
};

exports.getPropertyUnlockStatus = async (req, res) => {
  try {
    await ensurePropertyUnlockSchema();

    const userId = req.user.id;
    const propertyId = Number(req.params.propertyId);

    const result = await db.query(
      `SELECT id, unlocked_at, transaction_reference
       FROM tenant_property_unlocks
       WHERE tenant_id = $1 AND property_id = $2`,
      [userId, propertyId]
    );

    if (!result.rows.length) {
      return res.json({
        success: true,
        data: { unlocked: false, property_id: propertyId },
      });
    }

    res.json({
      success: true,
      data: {
        unlocked: true,
        property_id: propertyId,
        unlocked_at: result.rows[0].unlocked_at,
        reference: result.rows[0].transaction_reference,
      },
    });
  } catch (error) {
    req.logger.error("Property unlock status error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get property unlock status",
    });
  }
};

exports.getMyUnlockedProperties = async (req, res) => {
  try {
    await ensurePropertyUnlockSchema();
    const userId = req.user.id;

    // The properties table has rent_amount/payment_frequency, not price/price_frequency,
    // and photos live in property_photos rather than a media column. The mobile
    // PropertyCard reads rent_amount, payment_frequency, primary_photo, area and
    // state_name, so return those names directly.
    const result = await db.query(
      `SELECT
         tu.id,
         tu.property_id,
         tu.unlocked_at,
         tu.transaction_reference,
         p.title,
         p.city,
         p.area,
         p.property_type,
         p.bedrooms,
         p.bathrooms,
        p.parking_spaces,
        p.amenities,
        p.structured_features,
         p.rent_amount,
         p.payment_frequency,
         p.full_address,
         p.featured,
         s.state_name,
         (SELECT photo_url FROM property_photos
          WHERE property_id = p.id AND is_primary = TRUE LIMIT 1) AS primary_photo,
         (SELECT COUNT(*) FROM property_photos WHERE property_id = p.id) AS photo_count,
        (SELECT AVG(rating) FROM reviews WHERE property_id = p.id) AS avg_rating
       FROM tenant_property_unlocks tu
       JOIN properties p ON p.id = tu.property_id
       LEFT JOIN states s ON s.id = p.state_id
       WHERE tu.tenant_id = $1
       ORDER BY tu.unlocked_at DESC`,
      [userId]
    );

    res.json({
      success: true,
      data: result.rows
    });
  } catch (error) {
    req.logger.error('Get my unlocked properties error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get unlocked properties'
    });
  }
};

exports.getPropertyInspectionOptions = async (req, res) => {
  try {
    await ensurePropertyInspectionSchema();

    const userId = req.user.id;
    const result = await db.query(
      `SELECT
         a.id AS application_id,
         a.status AS application_status,
         a.created_at AS applied_at,
         p.id AS property_id,
         p.title AS property_title,
         p.rent_amount,
         p.payment_frequency,
         p.city,
         p.area,
         p.lga_name,
         p.full_address,
         s.state_name,
          pir.id AS inspection_request_id,
          pir.status AS inspection_status,
          COALESCE(pir.amount, $2::numeric) AS inspection_amount,
          pir.tenant_note AS inspection_note,
          pir.inspection_summary,
          pir.requested_at AS inspection_requested_at,
          pir.paid_at AS inspection_paid_at,
          pir.completed_at AS inspection_completed_at,
          pay.transaction_reference AS inspection_reference,
          pay.payment_status AS inspection_payment_status
       FROM applications a
       JOIN properties p ON p.id = a.property_id
       LEFT JOIN states s ON s.id = p.state_id
       LEFT JOIN property_inspection_requests pir
         ON pir.application_id = a.id AND pir.tenant_id = a.tenant_id
       LEFT JOIN payments pay ON pay.id = pir.payment_id
       WHERE a.tenant_id = $1
         AND a.status <> 'withdrawn'
       ORDER BY a.created_at DESC`,
      [userId, PROPERTY_INSPECTION_FEE_NGN]
    );

    return res.json({
      success: true,
      data: result.rows,
      meta: {
        amount: PROPERTY_INSPECTION_FEE_NGN,
        currency: 'NGN',
      },
    });
  } catch (error) {
    req.logger.error('Property inspection options error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load property inspection options',
    });
  }
};

exports.initializePropertyInspectionPayment = async (req, res) => {
  try {
    await ensurePropertyInspectionSchema();

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    if (!PAYSTACK_SECRET_KEY) {
      return res.status(500).json({
        success: false,
        message: 'Payment service is not configured',
      });
    }

    const userId = req.user.id;
    const applicationId = Number(req.body.application_id);
    const tenantNote = String(req.body.tenant_note || '').trim() || null;

    const applicationResult = await db.query(
      `SELECT
         a.id AS application_id,
         a.status AS application_status,
         p.id AS property_id,
         p.title AS property_title,
         p.full_address,
         p.city,
         p.area,
         p.lga_name,
         s.state_name,
         u.email,
         u.full_name
       FROM applications a
       JOIN properties p ON p.id = a.property_id
       LEFT JOIN states s ON s.id = p.state_id
       JOIN users u ON u.id = a.tenant_id
       WHERE a.id = $1
         AND a.tenant_id = $2
         AND a.status <> 'withdrawn'`,
      [applicationId, userId]
    );

    if (!applicationResult.rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Apply for the property first before requesting Amana RentalHub NG inspection',
      });
    }

    const application = applicationResult.rows[0];

    const existingResult = await db.query(
      `SELECT pir.*, pay.transaction_reference, pay.payment_status
       FROM property_inspection_requests pir
       LEFT JOIN payments pay ON pay.id = pir.payment_id
       WHERE pir.application_id = $1
         AND pir.tenant_id = $2`,
      [applicationId, userId]
    );
    const existing = existingResult.rows[0];

    if (existing && existing.status !== 'pending_payment') {
      return res.json({
        success: true,
        message: 'Inspection request already activated for this property',
        data: {
          already_requested: true,
          status: existing.status,
          reference: existing.transaction_reference,
          amount: existing.amount,
        },
      });
    }

    const paymentResult = await db.query(
      `INSERT INTO payments (
         user_id, payment_type, amount, currency,
         property_id, payment_method, payment_status
       )
       VALUES ($1, 'property_inspection_fee', $2, 'NGN', $3, 'paystack', 'pending')
       RETURNING id`,
      [userId, PROPERTY_INSPECTION_FEE_NGN, application.property_id]
    );
    const paymentId = paymentResult.rows[0].id;
    const reference = buildReference('INSPECTION', userId, applicationId, paymentId, Date.now());

    await db.query(
      'UPDATE payments SET transaction_reference = $1 WHERE id = $2',
      [reference, paymentId]
    );

    await db.query(
      `INSERT INTO property_inspection_requests (
         tenant_id, property_id, application_id, payment_id, amount, status, tenant_note
       )
       VALUES ($1, $2, $3, $4, $5, 'pending_payment', $6)
       ON CONFLICT (application_id)
       DO UPDATE SET
         payment_id = EXCLUDED.payment_id,
         amount = EXCLUDED.amount,
         status = 'pending_payment',
         tenant_note = EXCLUDED.tenant_note,
         updated_at = CURRENT_TIMESTAMP`,
      [
        userId,
        application.property_id,
        applicationId,
        paymentId,
        PROPERTY_INSPECTION_FEE_NGN,
        tenantNote,
      ]
    );

    const paystackResponse = await axios.post(
      `${PAYSTACK_BASE_URL}/transaction/initialize`,
      {
        email: requirePaymentEmail(application.email),
        amount: PROPERTY_INSPECTION_FEE_NGN * 100,
        reference,
        callback_url: `${FRONTEND_URL}/tenant/dashboard?inspection_reference=${encodeURIComponent(reference)}`,
        metadata: {
          payment_id: paymentId,
          user_id: userId,
          property_id: application.property_id,
          application_id: applicationId,
          payment_type: 'property_inspection_fee',
          full_name: application.full_name,
          property_title: application.property_title,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
      }
    );

    return res.json({
      success: true,
      message: 'Property inspection payment initialized',
      data: {
        payment_id: paymentId,
        property_id: application.property_id,
        application_id: applicationId,
        amount: PROPERTY_INSPECTION_FEE_NGN,
        authorization_url: paystackResponse.data.data.authorization_url,
        access_code: paystackResponse.data.data.access_code,
        reference: paystackResponse.data.data.reference,
      },
    });
  } catch (error) {
    req.logger.error('Property inspection initialization error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to initialize property inspection payment',
      error: error.message,
    });
  }
};

exports.verifyPropertyInspectionPayment = async (req, res) => {
  try {
    await ensurePropertyInspectionSchema();

    const { reference } = req.params;
    const userId = req.user.id;

    const paymentResult = await db.query(
      `SELECT *
       FROM payments
       WHERE transaction_reference = $1
         AND user_id = $2
         AND payment_type = 'property_inspection_fee'`,
      [reference, userId]
    );

    if (!paymentResult.rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Property inspection payment not found',
      });
    }

    const payment = paymentResult.rows[0];
    let transaction = payment.gateway_response || null;

    if (payment.payment_status !== 'completed') {
      if (!PAYSTACK_SECRET_KEY) {
        return res.status(500).json({
          success: false,
          message: 'Payment service is not configured',
        });
      }

      const paystackResponse = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
        { headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` } }
      );

      transaction = paystackResponse.data.data;
      if (transaction.status !== 'success') {
        return res.status(402).json({
          success: false,
          message: 'Payment not completed yet',
          status: transaction.status,
        });
      }

      await db.query(
        `UPDATE payments
         SET payment_status = 'completed',
             completed_at = CURRENT_TIMESTAMP,
             gateway_response = $1,
           payment_channel = $3
         WHERE id = $2`,
        [JSON.stringify(transaction), payment.id, transaction.channel]
      );
    }

    await db.query(
      `UPDATE property_inspection_requests
       SET status = CASE
             WHEN status = 'pending_payment' THEN 'paid'
             ELSE status
           END,
           paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP),
           updated_at = CURRENT_TIMESTAMP
       WHERE payment_id = $1
         AND tenant_id = $2`,
      [payment.id, userId]
    );

    return res.json({
      success: true,
      message: 'Property inspection request activated',
      data: {
        property_id: payment.property_id,
        amount: payment.amount,
        reference,
        gateway_status: transaction?.status || 'completed',
      },
    });
  } catch (error) {
    req.logger.error('Property inspection verification error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to verify property inspection payment',
    });
  }
};

exports.getTenantLocationAccessQuote = async (req, res) => {
  try {
    const { state_id, lga_name } = req.query;

    const access = await resolveTenantPropertyLocationAccess({
      tenantId: req.user.id,
      requestedStateId: state_id,
      requestedLgaName: lga_name,
    });

    if (access.allowed) {
      return res.json({
        success: true,
        payment_required: false,
        data: {
          location: access.location,
          source: access.source,
          grant_expires_at: access.grant?.expires_at || null,
        },
      });
    }

    return res.json({
      success: true,
      payment_required: true,
      code: access.code,
      message: access.message,
      data: {
        amount: access.quote.amount,
        base_amount: access.quote.base_amount,
        rule_scope: access.quote.rule_scope,
        access_days: access.quote.access_days,
        location: access.location,
        home_location: {
          state_id: access.profile?.preferred_state_id,
          state_name: access.profile?.state_name,
          lga_name: access.profile?.preferred_lga_name,
        },
      },
    });
  } catch (error) {
    req.logger.error('Tenant location access quote error:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || 'LOCATION_ACCESS_QUOTE_FAILED',
      message: error.message || 'Failed to get location access quote',
    });
  }
};

exports.initializeTenantLocationAccess = async (req, res) => {
  try {
    await ensureTenantLocationAccessSchema();

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array(),
      });
    }

    const userId = req.user.id;
    const { state_id, lga_name, payment_method = 'paystack' } = req.body;

    if (payment_method !== 'paystack') {
      return res.status(400).json({
        success: false,
        message: 'Location access payment currently supports Paystack only',
      });
    }

    const access = await resolveTenantPropertyLocationAccess({
      tenantId: userId,
      requestedStateId: state_id,
      requestedLgaName: lga_name,
    });

    if (access.allowed) {
      return res.json({
        success: true,
        payment_required: false,
        message: 'You already have access to this location',
        data: {
          location: access.location,
          source: access.source,
          grant_expires_at: access.grant?.expires_at || null,
        },
      });
    }

    if (!PAYSTACK_SECRET_KEY) {
      return res.status(500).json({
        success: false,
        message: 'Payment service is not configured',
      });
    }

    const quote = await buildLocationPaymentPayload({
      stateId: access.location.state_id,
      lgaName: access.location.lga_name,
    });

    const paymentResult = await db.query(
      `INSERT INTO payments (
         user_id, payment_type, amount, currency,
         payment_method, payment_status
       )
       VALUES ($1, 'tenant_location_access', $2, 'NGN', 'paystack', 'pending')
       RETURNING id`,
      [userId, quote.amount]
    );
    const paymentId = paymentResult.rows[0].id;
    const reference = buildReference('LOC', paymentId, Date.now());

    const query = new URLSearchParams({
      state_id: String(access.location.state_id),
      location_access_ref: reference,
    });

    if (access.location.lga_name) {
      query.set('lga_name', access.location.lga_name);
    }

    const callbackUrl = `${FRONTEND_URL}/properties?${query.toString()}`;

    const paystackResponse = await axios.post(
      `${PAYSTACK_BASE_URL}/transaction/initialize`,
      {
        email: requirePaymentEmail(req.user.email),
        amount: Number(quote.amount) * 100,
        reference,
        callback_url: callbackUrl,
        metadata: {
          payment_id: paymentId,
          user_id: userId,
          payment_type: 'tenant_location_access',
          state_id: access.location.state_id,
          state_name: access.location.state_name,
          lga_name: access.location.lga_name,
          amount: quote.amount,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
      }
    );

    await db.query(
      `UPDATE payments
       SET transaction_reference = $1
       WHERE id = $2`,
      [reference, paymentId]
    );

    await createTenantLocationAccessPayment({
      tenantId: userId,
      stateId: access.location.state_id,
      lgaName: access.location.lga_name,
      amount: quote.amount,
      paymentId,
      transactionReference: reference,
    });

    res.json({
      success: true,
      payment_required: true,
      message: `Pay N${Number(quote.amount).toLocaleString()} to browse properties in ${
        access.location.lga_name || access.location.state_name
      }.`,
      data: {
        payment_id: paymentId,
        amount: quote.amount,
        base_amount: quote.base_amount,
        rule_scope: quote.rule_scope,
        access_days: quote.access_days,
        location: access.location,
        authorization_url: paystackResponse.data.data.authorization_url,
        access_code: paystackResponse.data.data.access_code,
        reference,
      },
    });
  } catch (error) {
    req.logger.error('Initialize tenant location access error:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || 'LOCATION_ACCESS_PAYMENT_FAILED',
      message: error.message || 'Failed to initialize location access payment',
    });
  }
};

exports.verifyTenantLocationAccess = async (req, res) => {
  try {
    await ensureTenantLocationAccessSchema();

    const { reference } = req.params;
    const userId = req.user.id;
    const accessPayment = await getTenantLocationAccessPaymentByReference(reference, userId);

    if (!accessPayment) {
      return res.status(404).json({
        success: false,
        message: 'Location access payment not found',
      });
    }

    let transaction = accessPayment.gateway_response || null;

    if (accessPayment.payment_status !== 'completed') {
      if (!PAYSTACK_SECRET_KEY) {
        return res.status(500).json({
          success: false,
          message: 'Payment service is not configured',
        });
      }

      const paystackResponse = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
        {
          headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` },
        }
      );

      transaction = paystackResponse.data.data;

      if (transaction.status !== 'success') {
        return res.status(402).json({
          success: false,
          payment_required: true,
          message: 'Location access payment is not completed yet',
          status: transaction.status,
        });
      }

      const amountPaid = Number(transaction.amount || 0) / 100;
      if (amountPaid < Number(accessPayment.amount)) {
        return res.status(402).json({
          success: false,
          payment_required: true,
          message: 'Location access payment amount is insufficient',
        });
      }

      await db.query(
        `UPDATE payments
         SET payment_status = 'completed',
             completed_at = CURRENT_TIMESTAMP,
             gateway_response = $1,
           payment_channel = $3
         WHERE id = $2`,
        [JSON.stringify(transaction), accessPayment.payment_id, transaction.channel]
      );
    }

    const grant = await grantTenantLocationAccess({
      tenantId: userId,
      stateId: accessPayment.state_id,
      stateName: accessPayment.state_name,
      lgaName: accessPayment.lga_name,
      locationKey: accessPayment.location_key,
      paymentId: accessPayment.payment_id,
      transactionReference: reference,
      gatewayResponse: transaction,
    });

    res.json({
      success: true,
      message: 'Location access activated',
      data: {
        location: {
          state_id: grant.state_id,
          state_name: grant.state_name,
          lga_name: grant.lga_name,
          location_key: grant.location_key,
        },
        expires_at: grant.expires_at,
        reference,
      },
    });
  } catch (error) {
    req.logger.error('Verify tenant location access error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to verify location access payment',
    });
  }
};

// =====================================================
//        PLATFORM LAWYER DIRECTORY UNLOCK PAYMENT
// =====================================================

exports.initializeLawyerDirectoryUnlock = async (req, res) => {return res.status(410).json({success:false,message:'Public directory purchases are no longer available. Open Property Protection or Case Support from your dashboard.'});};

exports.verifyLawyerDirectoryUnlock = async (req, res) => {
  try {
    await ensureLawyerDirectoryUnlockSchema();

    const { reference } = req.params;
    const userId = req.user.id;

    const paymentResult = await db.query(
      `SELECT *
       FROM payments
       WHERE transaction_reference = $1
         AND user_id = $2
         AND payment_type = 'lawyer_directory_unlock'`,
      [reference, userId]
    );

    if (!paymentResult.rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Lawyer directory payment not found',
      });
    }

    const payment = paymentResult.rows[0];

    if (payment.payment_status !== 'completed') {
      const paystackResponse = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
        {
          headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` },
        }
      );

      const transaction = paystackResponse.data.data;
      if (transaction.status !== 'success') {
        return res.status(400).json({
          success: false,
          message: 'Payment verification failed',
          status: transaction.status,
        });
      }

      await db.query(
        `UPDATE payments
         SET payment_status = 'completed',
             completed_at = CURRENT_TIMESTAMP,
             gateway_response = $1,
           payment_channel = $3
         WHERE id = $2`,
        [JSON.stringify(transaction), payment.id, transaction.channel]
      );
    }

    await db.query(
      `INSERT INTO lawyer_directory_unlocks (
         user_id, payment_id, transaction_reference
       )
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id)
       DO UPDATE SET
         payment_id = EXCLUDED.payment_id,
         transaction_reference = EXCLUDED.transaction_reference,
         unlocked_at = CURRENT_TIMESTAMP`,
      [userId, payment.id, reference]
    );

    return res.json({
      success: true,
      message: 'Lawyer directory unlocked successfully',
      data: {
        reference,
        amount: LAWYER_DIRECTORY_UNLOCK_PRICE_NGN,
      },
    });
  } catch (error) {
    req.logger.error('Lawyer directory unlock verification error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to verify lawyer directory payment',
    });
  }
};

exports.getLawyerDirectoryUnlockStatus = async (req, res) => {
  try {
    await ensureWalletLedgerSchema();
    const unlockStatus = await readLawyerDirectoryUnlockStatus(req.user.id);
    const walletResult = await db.query(
      `SELECT balance FROM wallets WHERE user_id = $1 LIMIT 1`,
      [req.user.id]
    );
    const walletBalance = walletResult.rows.length
      ? Number(walletResult.rows[0].balance)
      : 0;

    return res.json({
      success: true,
      data: {
        unlocked: unlockStatus.unlocked,
        unlocked_at: unlockStatus.unlock?.unlocked_at || null,
        reference: unlockStatus.unlock?.transaction_reference || null,
        amount: LAWYER_DIRECTORY_UNLOCK_PRICE_NGN,
        available_balance: walletBalance,
        payment_method: 'wallet',
      },
    });
  } catch (error) {
    req.logger.error('Lawyer directory unlock status error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to get lawyer directory unlock status',
    });
  }
};


// =====================================================
//           LANDLORD LISTING PAYMENT
// =====================================================

exports.initializeListingPayment = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const userId = req.user.id;
    const { plan_id, property_id, payment_method } = req.body;

    const plan = LISTING_PLANS.find((p) => p.id === plan_id);
    if (!plan) {
      return res.status(404).json({
        success: false,
        message: "Listing plan not found"
      });
    }

    const propertyId = property_id ? Number(property_id) : null;
    if (plan.id === FEATURED_LISTING_PLAN_ID && !propertyId) {
      return res.status(400).json({
        success: false,
        message: "Choose the property you want to feature",
      });
    }

    if (propertyId) {
      const propertyResult = await db.query(
        `SELECT id, landlord_id, is_verified, is_available, deleted_at
           FROM properties
          WHERE id = $1`,
        [propertyId]
      );
      const property = propertyResult.rows[0];

      if (!property || property.deleted_at) {
        return res.status(404).json({
          success: false,
          message: "Property not found",
        });
      }

      if (Number(property.landlord_id) !== Number(userId)) {
        return res.status(403).json({
          success: false,
          message: "You can only pay for your own property",
        });
      }

      if (
        plan.id === FEATURED_LISTING_PLAN_ID &&
        (!property.is_verified || !property.is_available)
      ) {
        return res.status(400).json({
          success: false,
          message: "Only verified and available properties can be featured",
        });
      }
    }

    const userResult = await db.query(
      "SELECT email, full_name FROM users WHERE id = $1",
      [userId]
    );
    const user = userResult.rows[0];

    const paymentResult = await db.query(
      `INSERT INTO payments (user_id, payment_type, amount, currency,
                             property_id, payment_method, payment_status,
                             listing_plan_id, listing_duration_days)
       VALUES ($1, 'landlord_listing', $2, 'NGN', $3, $4, 'pending', $5, $6)
       RETURNING id`,
      [userId, plan.price, propertyId, payment_method, plan.id, plan.duration_days]
    );

    const paymentId = paymentResult.rows[0].id;
    const reference = buildReference('LIST', paymentId, Date.now());

    if (payment_method === "paystack") {
      const paystackResponse = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,
        {
          email: requirePaymentEmail(user.email),
          amount: plan.price * 100,
          reference,
          callback_url: `${FRONTEND_URL}/my-properties?listing_reference=${encodeURIComponent(reference)}`,
          metadata: {
            payment_id: paymentId,
            user_id: userId,
            plan_id: plan.id,
            property_id: propertyId,
            payment_type: "landlord_listing",
            full_name: user.full_name,
            duration_days: plan.duration_days,
            featured: Boolean(plan.featured)
          }
        },
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
            "Content-Type": "application/json"
          }
        }
      );

      await db.query(
        "UPDATE payments SET transaction_reference = $1 WHERE id = $2",
        [paystackResponse.data.data.reference, paymentId]
      );

      return res.json({
        success: true,
        message: "Payment initialized",
        data: {
          payment_id: paymentId,
          authorization_url: paystackResponse.data.data.authorization_url,
          access_code: paystackResponse.data.data.access_code,
          reference: paystackResponse.data.data.reference,
          amount: plan.price,
          plan_id: plan.id,
          duration_days: plan.duration_days,
        }
      });
    }

    if (payment_method === "bank_transfer") {
      const bankTransferService = require('./bankTransferService');
      try {
        await bankTransferService.ensureSchema();
        const accounts = await bankTransferService.listActiveAccounts();
        if (!Array.isArray(accounts) || accounts.length === 0) {
          return res.status(503).json({
            success: false,
            message: "Bank transfer is currently unavailable for this payment type",
          });
        }

        await db.query(
          "UPDATE payments SET transaction_reference = $1 WHERE id = $2",
          [reference, paymentId]
        );

        return res.json({
          success: true,
          message: "Please transfer to the account below",
          data: {
            payment_id: paymentId,
            amount: plan.price,
            reference,
            plan_id: plan.id,
            duration_days: plan.duration_days,
            accounts: accounts.map(a => ({
              id: a.id,
              bank_name: a.bank_name,
              account_name: a.account_name,
              account_number: a.account_number,
              sort_code: a.sort_code,
              instructions: a.instructions,
            })),
          }
        });
      } catch (e) {
        logger.error('Bank transfer accounts lookup failed for listing payment', e);
        return res.status(503).json({
          success: false,
          message: "Bank transfer is currently unavailable for this payment type",
        });
      }
    }
  } catch (error) {
    req.logger.error("Listing payment initialization error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to initialize listing payment",
      error: error.message
    });
  }
};



// =====================================================
//          VERIFY LISTING PAYMENT
// =====================================================

exports.verifyListingPayment = async (req, res) => {
  try {
    const { reference } = req.params;
    const userId = req.user.id;

    const paystackResponse = await axios.get(
      `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
      {
        headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` }
      }
    );

    const transaction = paystackResponse.data.data;

    if (transaction.status !== "success") {
      return res.status(400).json({
        success: false,
        message: "Payment verification failed",
        status: transaction.status
      });
    }

    const paymentResult = await db.query(
      "SELECT * FROM payments WHERE transaction_reference = $1 AND user_id = $2",
      [reference, userId]
    );

    if (paymentResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found"
      });
    }

    const payment = paymentResult.rows[0];
    const metadata = transaction.metadata || {};

    if (payment.payment_type !== 'landlord_listing') {
      return res.status(400).json({
        success: false,
        message: "Invalid listing payment reference"
      });
    }

    // Amount cross-check: Paystack returns kobo, payment.amount is NGN
    if (Math.round(Number(payment.amount) * 100) !== transaction.amount) {
      return res.status(400).json({
        success: false,
        message: "Payment amount does not match the recorded amount"
      });
    }

    if (payment.payment_status === 'completed') {
      return res.json({
        success: true,
        message: "Listing payment already verified",
        data: {
          property_id: payment.property_id,
          amount_paid: transaction.amount / 100,
          featured: payment.listing_plan_id === FEATURED_LISTING_PLAN_ID,
        }
      });
    }

    if (payment.payment_status !== 'pending') {
      return res.status(409).json({
        success: false,
        message: `This payment can no longer be completed because it is ${payment.payment_status}.`,
      });
    }

    const completion = await db.query(
      `UPDATE payments 
       SET payment_status = 'completed',
           completed_at = CURRENT_TIMESTAMP,
           gateway_response = $1,
           payment_channel = $3
       WHERE id = $2 AND payment_status = 'pending'
       RETURNING id`,
      [JSON.stringify(transaction), payment.id, transaction.channel]
    );

    if (!completion.rows[0]) {
      const refreshed = await db.query(
        'SELECT payment_status FROM payments WHERE id = $1',
        [payment.id]
      );
      if (refreshed.rows[0]?.payment_status === 'completed') {
        return res.json({
          success: true,
          message: "Listing payment already verified",
          data: {
            property_id: payment.property_id,
            amount_paid: transaction.amount / 100,
            featured: payment.listing_plan_id === FEATURED_LISTING_PLAN_ID,
          }
        });
      }
      return res.status(409).json({
        success: false,
        message: "This payment can no longer be completed. Please contact support.",
      });
    }

    const planId =
      payment.listing_plan_id ||
      metadata.plan_id ||
      (normalizeFeaturedFlag(metadata.featured) ? FEATURED_LISTING_PLAN_ID : null);
    const days = payment.listing_duration_days || metadata.duration_days || 30;
    const featured = planId === FEATURED_LISTING_PLAN_ID;
    let appliedProperty = null;

    if (payment.property_id) {
      appliedProperty = await applyListingPlanToProperty(db, {
        planId,
        propertyId: payment.property_id,
        userId,
        days,
        paymentId: payment.id,
      });

      if (!appliedProperty) {
        await db.query(
          `UPDATE payments
              SET payment_status = 'pending',
                  completed_at = NULL,
                  gateway_response = NULL,
                  payment_channel = NULL
            WHERE id = $1 AND payment_status = 'completed'`,
          [payment.id]
        );
        req.logger.error('Listing payment could not apply the property entitlement; returned the payment to pending', {
          paymentId: payment.id,
          propertyId: payment.property_id,
          userId,
        });
        return res.status(409).json({
          success: false,
          message: "Payment was received but the property is no longer available for this update. Please contact support.",
        });
      }
    }

    await commissionService.processPaymentCommission(payment.id);

    res.json({
      success: true,
      message: "Listing payment successful!",
      data: {
        property_id: payment.property_id,
        amount_paid: transaction.amount / 100,
        duration_days: days,
        featured,
        featured_until: appliedProperty?.featured_until || null,
      }
    });
  } catch (error) {
    req.logger.error("Listing payment verification error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to verify listing payment"
    });
  }
};



// =====================================================
//                 RENT PAYMENT
// =====================================================

// A tenant may pay rent for a property only if they have a completed rent
// payment for it or an approved application. Anything else must use the
// on-behalf flow, so a tenant cannot pay for a property that is not theirs.
async function isTenantEligibleForProperty(tenantId, propertyId) {
  const result = await db.query(
    `SELECT 1 FROM payments
       WHERE user_id = $1 AND property_id = $2
         AND payment_type = 'rent_payment' AND payment_status = 'completed'
     UNION
     SELECT 1 FROM applications
       WHERE tenant_id = $1 AND property_id = $2 AND status = 'approved'
     LIMIT 1`,
    [tenantId, propertyId]
  );
  return result.rows.length > 0;
}

// Email + SMS the parties to a rent payment. Best-effort; never blocks money.
async function notifyRentPayment(paymentId, event) {
  try {
    const result = await db.query(
      `SELECT p.id, p.user_id, p.payer_user_id, p.amount, p.property_id, p.payment_type, p.payment_status,
              tenant.email AS tenant_email, tenant.phone AS tenant_phone, tenant.full_name AS tenant_name,
              payer.email AS payer_email, payer.phone AS payer_phone, payer.full_name AS payer_name,
              prop.title AS property_title
       FROM payments p
       JOIN users tenant ON tenant.id = p.user_id
       LEFT JOIN users payer ON payer.id = p.payer_user_id
       LEFT JOIN properties prop ON prop.id = p.property_id
       WHERE p.id = $1`,
      [paymentId]
    );
    const row = result.rows[0];
    if (!row || row.payment_type !== 'rent_payment' || !['initiated','completed'].includes(event)) return;
    if (event === 'completed' && row.payment_status !== 'completed') return;

    const amount = `NGN ${Number(row.amount || 0).toLocaleString('en-NG')}`;
    const title = row.property_title || 'a property';
    const started = event === 'initiated';
    const tenantMsg = started
      ? `A rent payment of ${amount} for ${title} has been started on your behalf${row.payer_name ? ` by ${row.payer_name}` : ''}. If you did not expect this, contact support@rentalhub.com.ng.`
      : `Your rent payment of ${amount} for ${title} was completed.`;
    const payerMsg = started
      ? `You started a rent payment of ${amount} for ${title}${row.tenant_name ? ` (for ${row.tenant_name})` : ''}. If this was not you, contact support@rentalhub.com.ng immediately.`
      : `Your rent payment of ${amount} for ${title} was completed.`;

    const deliver = async (email, phone, message) => {
      if (email) {
        await sendEmail({
          to: email,
          subject: `Amana RentalHub rent payment #${row.id}`,
          html: `<p>${message}</p><p>— Amana RentalHub NG</p>`,
        }).catch((error) => logger.error(`Rent payment email failed: ${error.message}`));
      }
      if (phone) {
        await sendSMS(phone, `Amana RentalHub: ${message}`).catch((error) =>
          logger.error(`Rent payment SMS failed: ${error.message}`)
        );
      }
    };

    await deliver(row.tenant_email, row.tenant_phone, tenantMsg);
    if (row.payer_user_id && row.payer_user_id !== row.user_id) {
      await deliver(row.payer_email, row.payer_phone, payerMsg);
    } else {
      await deliver(row.tenant_email, row.tenant_phone, payerMsg);
    }

    if (event === 'completed') {
      await createNotification(
        row.user_id,
        'rent_payment_success',
        'Rent Payment Successful',
        tenantMsg,
        `/payment-history?paymentId=${paymentId}`,
        `rent-payment-success:${paymentId}`
      );
      try {
        const spokenNotificationService = require('../config/utils/spokenNotificationService');
        const prefResult = await db.query(
          'SELECT preferences FROM user_notification_preferences WHERE user_id = $1',
          [row.user_id]
        );
        const prefs = prefResult.rows[0]?.preferences || {};
        const lang = spokenNotificationService.normalizeLanguage(prefs.spokenNotificationLanguage || 'en');
        await spokenNotificationService.emitSpokenEvent({
          userId: row.user_id,
          eventType: spokenNotificationService.EVENT_TYPES.RENT_PAYMENT_SUCCESS,
          sourceType: 'payment',
          sourceId: paymentId,
          dedupKey: `rent-payment-success:${paymentId}`,
          title: 'Rent Payment Successful',
          message: 'Your rent payment was successful. You can view the receipt details in the app.',
          language: lang,
          audioKey: 'rent_payment_success_v1',
          payload: { kind: 'rent_payment', paymentId },
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        });
      } catch (spokenError) {
        logger.error(`Rent payment spoken notification error: ${spokenError.message}`);
      }
    }
  } catch (error) {
    logger.error(`Rent payment notification error: ${error.message}`);
  }
}

exports.initializeRentPayment = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }

    const userId = req.user.id;
    const { property_id, amount, payment_method } = req.body;

    const MIN_RENT_PAYMENT_NGN = 1000;
    if (!Number.isFinite(Number(amount)) || Number(amount) < MIN_RENT_PAYMENT_NGN) {
      return res.status(400).json({
        success: false,
        message: `Minimum rent payment amount is ₦${MIN_RENT_PAYMENT_NGN}`,
      });
    }

    // Validate property
    const propertyResult = await db.query(
      `SELECT p.id, p.landlord_id, p.title, p.rent_amount, p.payment_frequency,
              u.email AS landlord_email, 
              u.full_name AS landlord_name
       FROM properties p
       JOIN users u ON p.landlord_id = u.id
       WHERE p.id = $1`,
      [property_id]
    );

    if (propertyResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Property not found"
      });
    }

    const property = propertyResult.rows[0];

    // Ownership gate: a tenant may only pay rent for a property they have an
    // approved application for or have already paid rent on. Otherwise the
    // on-behalf flow must be used, so a tenant cannot pay for a property that
    // is not theirs (and cannot mistakenly pay for another tenant's property).
    const eligibleForProperty = await isTenantEligibleForProperty(userId, property_id);
    if (!eligibleForProperty) {
      return res.status(403).json({
        success: false,
        code: 'RENT_PAYMENT_NOT_ELIGIBLE',
        message: 'You can only pay rent for a property you have applied for and been approved, or have paid before. To pay for someone else, ask them to share a rent payment link.',
      });
    }

    // Reject amounts that are unreasonably below the listed rent for the period.
    // rent_amount is stored per payment_frequency (monthly or yearly).
    const listedRent = Number(property.rent_amount);
    if (Number.isFinite(listedRent) && listedRent > 0) {
      const monthlyEquivalent =
        String(property.payment_frequency || '').toLowerCase() === 'yearly'
          ? listedRent / 12
          : listedRent;
      const MIN_PAYMENT_RATIO = 0.5;
      if (Number(amount) < monthlyEquivalent * MIN_PAYMENT_RATIO) {
        return res.status(400).json({
          success: false,
          message: 'Amount is significantly below the listed rent for this property',
        });
      }
    }

    // Get tenant info
    const userResult = await db.query(
      "SELECT email, full_name FROM users WHERE id = $1",
      [userId]
    );

    const user = userResult.rows[0];

    const multiplePropertyRequirement = await resolveTenantMultiplePropertyRequirement({
      tenantId: userId,
      propertyId: property_id,
    });

    if (multiplePropertyRequirement.required) {
      const quote = await buildTenantMultiplePropertySubscriptionQuote({ userId });
      const funding = await buildSubscriptionFundingSnapshot({
        userId,
        userType: 'tenant',
        amount: quote.amount,
      });

      return res.status(402).json({
        success: false,
        code: 'MULTIPLE_PROPERTY_SUBSCRIPTION_REQUIRED',
        message: `You can rent one property on your tenant account. Activate the multiple property subscription for ${Number(quote.amount).toLocaleString('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 0 })} to rent another property.`,
        data: {
          subscription_type: 'multiple_property',
          rented_properties_count: multiplePropertyRequirement.rented_properties_count,
          quote,
          funding,
        },
      });
    }

    // Platform commission (2.5%)
    const platformFee = amount * 0.025;
    const landlordAmount = amount - platformFee;

    // Save payment record
    const initiatedIp = req.ip || null;
    const initiatedUserAgent = req.headers['user-agent'] || null;
    const consentConfirmed = req.body.consent === true || req.body.consent === 'true';

    const paymentResult = await db.query(
      `INSERT INTO payments (user_id, payment_type, amount, currency,
                             property_id, payment_method, payment_status,
                             initiated_ip, initiated_user_agent, consent_confirmed)
       VALUES ($1, 'rent_payment', $2, 'NGN', $3, $4, 'pending', $5, $6, $7)
       RETURNING id`,
      [userId, amount, property_id, payment_method, initiatedIp, initiatedUserAgent, consentConfirmed]
    );

    const paymentId = paymentResult.rows[0].id;

    await notifyRentPayment(paymentId, 'initiated');

    if (payment_method === "paystack") {
      const paystackResponse = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,
        {
          email: requirePaymentEmail(user.email),
          amount: amount * 100,
          reference: buildReference('RENT', paymentId, Date.now()),
          callback_url: `${FRONTEND_URL}/payment/verify-rent`,
          metadata: {
            payment_id: paymentId,
            user_id: userId,
            property_id: property_id,
            landlord_id: property.landlord_id,
            payment_type: "rent_payment",
            tenant_name: user.full_name,
            landlord_name: property.landlord_name,
            property_title: property.title,
            platform_fee: platformFee,
            landlord_amount: landlordAmount
          }
        },
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
            "Content-Type": "application/json"
          }
        }
      );

      await db.query(
        "UPDATE payments SET transaction_reference = $1 WHERE id = $2",
        [paystackResponse.data.data.reference, paymentId]
      );

      return res.json({
        success: true,
        message: "Rent payment initialized",
        data: {
          payment_id: paymentId,
          authorization_url: paystackResponse.data.data.authorization_url,
          access_code: paystackResponse.data.data.access_code,
          reference: paystackResponse.data.data.reference,
          total_amount: amount,
          platform_fee: platformFee,
          landlord_receives: landlordAmount
        }
      });
    }

    if (payment_method === "bank_transfer") {
      const bankTransferService = require('./bankTransferService');
      try {
        await bankTransferService.ensureSchema();
        const accounts = await bankTransferService.listActiveAccounts ? bankTransferService.listActiveAccounts() : [];
        if (!Array.isArray(accounts) || accounts.length === 0) {
          return res.status(503).json({
            success: false,
            message: "Bank transfer is currently unavailable for this payment type",
          });
        }
        return res.json({
          success: true,
          message: "Please transfer to the account below",
          data: {
            payment_id: paymentId,
            amount,
            reference: buildReference('RENT', paymentId, Date.now()),
            platform_fee: platformFee,
            landlord_receives: landlordAmount,
            accounts: accounts.map(a => ({
              id: a.id,
              bank_name: a.bank_name,
              account_name: a.account_name,
              account_number: a.account_number,
              sort_code: a.sort_code,
              instructions: a.instructions,
            })),
          }
        });
      } catch (e) {
        logger.error('Bank transfer accounts lookup failed for rent payment', e);
        return res.status(503).json({
          success: false,
          message: "Bank transfer is currently unavailable for this payment type",
        });
      }
    }
  } catch (error) {
    req.logger.error("Rent payment initialization error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to initialize rent payment",
      error: error.message
    });
  }
};




// ================= OPTION 2: PAY RENT ON BEHALF =================
// Tenant A creates a one-time link; any logged-in user (another tenant, or a
// landlord paying for a child who is a tenant) pays A's rent. The payment row
// belongs to tenant A (ownership/history/crediting follow A); payer_user_id
// records who actually paid.

const getActiveRentPaymentRequest = async (token) => {
  const result = await db.query(
    `SELECT r.id, r.tenant_user_id, r.property_id, r.amount, r.status, r.expires_at,
            t.email AS tenant_email, t.full_name AS tenant_name
     FROM rent_payment_requests r
     JOIN users t ON t.id = r.tenant_user_id
     WHERE r.token = $1`,
    [String(token || '').trim()]
  );
  return result.rows[0] || null;
};

exports.createRentPaymentRequest = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }
    const tenantUserId = req.user.id;
    const propertyId = Number(req.body.property_id);

    const propertyResult = await db.query(
      `SELECT id, landlord_id, title, rent_amount, payment_frequency
       FROM properties WHERE id = $1`,
      [propertyId]
    );
    const property = propertyResult.rows[0];
    if (!property) {
      return res.status(404).json({ success: false, message: 'Property not found.' });
    }
    const rent = Number(property.rent_amount);
    if (!Number.isFinite(rent) || rent <= 0) {
      return res.status(400).json({ success: false, message: 'This property has no listed rent yet.' });
    }

    const crypto = require('crypto');
    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

    const result = await db.query(
      `INSERT INTO rent_payment_requests (tenant_user_id, property_id, amount, token, expires_at,
                                          created_ip, created_user_agent, consent_confirmed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING id, amount, token, expires_at`,
      [tenantUserId, propertyId, rent, token, expiresAt, req.ip || null, req.headers['user-agent'] || null]
    );
    const created = result.rows[0];

    return res.json({
      success: true,
      message: 'Rent payment link created. Share it with the person who will pay.',
      data: {
        request_id: created.id,
        amount: Number(created.amount),
        expires_at: created.expires_at,
        token: created.token,
        link: `${FRONTEND_URL}/pay-for-rent/${created.token}`,
      },
    });
  } catch (error) {
    req.logger.error('Create rent payment request error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create the rent payment link.' });
  }
};

exports.getRentPaymentRequest = async (req, res) => {
  try {
    const request = await getActiveRentPaymentRequest(req.params.token);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Payment link not found.' });
    }
    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'This payment link has already been used.' });
    }
    if (new Date(request.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ success: false, message: 'This payment link has expired. Ask the tenant for a new one.' });
    }
    return res.json({
      success: true,
      data: {
        tenant_name: request.tenant_name,
        property_id: request.property_id,
        amount: Number(request.amount),
        expires_at: request.expires_at,
      },
    });
  } catch (error) {
    req.logger.error('Get rent payment request error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load the payment link.' });
  }
};

exports.initializeHelpRentPayment = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }
    const payerUserId = req.user.id;
    const paymentMethod = req.body.payment_method;
    const request = await getActiveRentPaymentRequest(req.params.token);
    if (!request) {
      return res.status(404).json({ success: false, message: 'Payment link not found.' });
    }
    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'This payment link has already been used.' });
    }
    if (new Date(request.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ success: false, message: 'This payment link has expired. Ask the tenant for a new one.' });
    }

    const amount = Number(request.amount);
    const tenantUserId = request.tenant_user_id;

    const payerResult = await db.query(
      'SELECT email, full_name FROM users WHERE id = $1',
      [payerUserId]
    );
    const payer = payerResult.rows[0];
    if (!payer) {
      return res.status(404).json({ success: false, message: 'Payer not found.' });
    }

    const propertyResult = await db.query(
      `SELECT p.id, p.landlord_id, p.title,
              u.email AS landlord_email, u.full_name AS landlord_name
       FROM properties p
       JOIN users u ON p.landlord_id = u.id
       WHERE p.id = $1`,
      [request.property_id]
    );
    const property = propertyResult.rows[0];
    if (!property) {
      return res.status(404).json({ success: false, message: 'Property not found.' });
    }

    // On-behalf must respect the same multiple-property subscription rule as a
    // normal rent payment, so it cannot be used to bypass that gate.
    const multiplePropertyRequirement = await resolveTenantMultiplePropertyRequirement({
      tenantId: tenantUserId,
      propertyId: request.property_id,
    });
    if (multiplePropertyRequirement.required) {
      const quote = await buildTenantMultiplePropertySubscriptionQuote({ userId: tenantUserId });
      const funding = await buildSubscriptionFundingSnapshot({
        userId: tenantUserId,
        userType: 'tenant',
        amount: quote.amount,
      });
      return res.status(402).json({
        success: false,
        code: 'MULTIPLE_PROPERTY_SUBSCRIPTION_REQUIRED',
        message: `This tenant can rent one property on their account. Activate the multiple property subscription for ${Number(quote.amount).toLocaleString('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 0 })} to rent another property.`,
        data: {
          subscription_type: 'multiple_property',
          rented_properties_count: multiplePropertyRequirement.rented_properties_count,
          quote,
          funding,
        },
      });
    }

    const platformFee = amount * 0.025;
    const landlordAmount = amount - platformFee;

    const beneficiaryConfirmed = req.body.beneficiary_confirm === true || req.body.beneficiary_confirm === 'true';

    const paymentResult = await db.query(
      `INSERT INTO payments (user_id, payer_user_id, payment_type, amount, currency,
                             property_id, payment_method, payment_status,
                             initiated_ip, initiated_user_agent, consent_confirmed)
       VALUES ($1, $2, 'rent_payment', $3, 'NGN', $4, $5, 'pending', $6, $7, $8)
       RETURNING id`,
      [
        tenantUserId,
        payerUserId,
        amount,
        request.property_id,
        paymentMethod,
        req.ip || null,
        req.headers['user-agent'] || null,
        beneficiaryConfirmed,
      ]
    );
    const paymentId = paymentResult.rows[0].id;

    // Single use: mark the link used at initialization so it cannot be replayed.
    await db.query(
      `UPDATE rent_payment_requests
       SET status = 'used', payer_user_id = $2, used_at = CURRENT_TIMESTAMP,
           beneficiary_confirmed_at = CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE beneficiary_confirmed_at END
       WHERE id = $1`,
      [request.id, payerUserId, beneficiaryConfirmed]
    );

    await notifyRentPayment(paymentId, 'initiated');

    if (paymentMethod === 'paystack') {
      const paystackResponse = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,
        {
          email: requirePaymentEmail(payer.email),
          amount: amount * 100,
          reference: buildReference('RENT', paymentId, Date.now()),
          callback_url: `${FRONTEND_URL}/payment/verify-rent`,
          metadata: {
            payment_id: paymentId,
            user_id: tenantUserId,
            payer_user_id: payerUserId,
            property_id: request.property_id,
            landlord_id: property.landlord_id,
            payment_type: 'rent_payment',
            tenant_name: request.tenant_name,
            landlord_name: property.landlord_name,
            property_title: property.title,
            platform_fee: platformFee,
            landlord_amount: landlordAmount,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
            'Content-Type': 'application/json',
          },
        }
      );

      await db.query(
        'UPDATE payments SET transaction_reference = $1 WHERE id = $2',
        [paystackResponse.data.data.reference, paymentId]
      );

      return res.json({
        success: true,
        message: 'Rent payment initialized',
        data: {
          payment_id: paymentId,
          authorization_url: paystackResponse.data.data.authorization_url,
          access_code: paystackResponse.data.data.access_code,
          reference: paystackResponse.data.data.reference,
          total_amount: amount,
          platform_fee: platformFee,
          landlord_receives: landlordAmount,
          paid_on_behalf_of: tenantUserId,
        },
      });
    }

    // bank_transfer
    if (paymentMethod === 'bank_transfer') {
      const bankTransferService = require('./bankTransferService');
      try {
        await bankTransferService.ensureSchema();
        const accounts = await bankTransferService.listActiveAccounts ? bankTransferService.listActiveAccounts() : [];
        if (!Array.isArray(accounts) || accounts.length === 0) {
          return res.status(503).json({
            success: false,
            message: "Bank transfer is currently unavailable for this payment type",
          });
        }
        return res.json({
          success: true,
          message: 'Please transfer to the account below',
          data: {
            payment_id: paymentId,
            amount,
            reference: buildReference('RENT', paymentId, Date.now()),
            platform_fee: platformFee,
            landlord_receives: landlordAmount,
            paid_on_behalf_of: tenantUserId,
            accounts: accounts.map(a => ({
              id: a.id,
              bank_name: a.bank_name,
              account_name: a.account_name,
              account_number: a.account_number,
              sort_code: a.sort_code,
              instructions: a.instructions,
            })),
          },
        });
      } catch (e) {
        logger.error('Bank transfer accounts lookup failed for pay rent on behalf', e);
        return res.status(503).json({
          success: false,
          message: "Bank transfer is currently unavailable for this payment type",
        });
      }
    }
    return res.status(400).json({ success: false, message: 'Unsupported payment method' });
  } catch (error) {
    req.logger.error('Pay rent on behalf error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to initialize the rent payment.',
      error: error.message,
    });
  }
};

// Properties a tenant may request rent help for: (1) properties they already
// paid rent on, and (2) properties their application was APPROVED for (landlord
// accepted) but rent is not yet paid. Pending/submitted applications are NOT
// included. Amounts stay server-computed from each property's listed rent.
exports.getRentHelpEligibleProperties = async (req, res) => {
  try {
    const tenantUserId = req.user.id;

    const paidResult = await db.query(
      `SELECT DISTINCT p.id AS property_id, p.title, p.rent_amount, 'paid' AS source
       FROM payments pay
       JOIN properties p ON p.id = pay.property_id
       WHERE pay.user_id = $1
         AND pay.payment_type = 'rent_payment'
         AND pay.payment_status = 'completed'`,
      [tenantUserId]
    );

    const approvedResult = await db.query(
      `SELECT DISTINCT p.id AS property_id, p.title, p.rent_amount, 'approved' AS source
       FROM applications a
       JOIN properties p ON p.id = a.property_id
       WHERE a.tenant_id = $1
         AND a.status = 'approved'
         AND NOT EXISTS (
           SELECT 1 FROM payments x
           WHERE x.user_id = $1
             AND x.property_id = p.id
             AND x.payment_type = 'rent_payment'
             AND x.payment_status = 'completed'
         )`,
      [tenantUserId]
    );

    const seen = new Set();
    const properties = [];
    for (const row of [...paidResult.rows, ...approvedResult.rows]) {
      if (seen.has(row.property_id)) continue;
      seen.add(row.property_id);
      properties.push({
        property_id: row.property_id,
        title: row.title,
        rent_amount: Number(row.rent_amount || 0),
        source: row.source,
      });
    }

    return res.json({ success: true, data: { properties } });
  } catch (error) {
    req.logger.error('Get rent help eligible properties error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load your rent help options.' });
  }
};

// Receipts for on-behalf rent payments (payer B paid tenant A's rent). Sends
// an email to both tenant A (obligor) and payer B. Idempotent via
// payments.receipts_sent_at so the webhook and verify endpoint never double-send.
const maybeSendRentOnBehalfReceipts = async (paymentId) => {
  if (!paymentId) return;
  try {
    const result = await db.query(
      `SELECT p.id, p.user_id, p.payer_user_id, p.amount, p.property_id, p.receipts_sent_at,
              tenant.email AS tenant_email, tenant.full_name AS tenant_name,
              payer.email AS payer_email, payer.full_name AS payer_name,
              prop.title AS property_title
       FROM payments p
       JOIN users tenant ON tenant.id = p.user_id
       LEFT JOIN users payer ON payer.id = p.payer_user_id
       LEFT JOIN properties prop ON prop.id = p.property_id
       WHERE p.id = $1 AND p.payment_type = 'rent_payment'
         AND p.payer_user_id IS NOT NULL
         AND p.receipts_sent_at IS NULL`,
      [paymentId]
    );
    const payment = result.rows[0];
    if (!payment || !payment.tenant_email) return;

    const { sendEmail } = require('../config/utils/mailer');
    const { getFrontendUrl } = require('../config/utils/frontendUrl');
    const url = `${getFrontendUrl()}/payment-history`;
    const amount = Number(payment.amount || 0).toLocaleString('en-NG', {
      style: 'currency',
      currency: 'NGN',
      minimumFractionDigits: 0,
    });
    const propertyTitle = payment.property_title || 'your property';
    const payerLabel = payment.payer_name ? ` (${payment.payer_name})` : '';

    const esc = (value) =>
      String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const wrap = (heading, body) => `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827;">
        <h2 style="margin-bottom: 8px;">${esc(heading)}</h2>
        <p>${body}</p>
        <p><a href="${url}" style="color: #2563eb;">View your payment history</a></p>
      </div>`;

    await sendEmail({
      to: payment.tenant_email,
      subject: 'Someone paid your rent for you',
      html: wrap(
        'Your rent was paid',
        `Your rent of <strong>${amount}</strong> for <strong>${esc(propertyTitle)}</strong> was paid on your behalf${esc(payerLabel)}.`
      ),
    });

    if (payment.payer_email) {
      await sendEmail({
        to: payment.payer_email,
        subject: `Receipt: you paid rent on behalf of ${payment.tenant_name || 'a tenant'}`,
        html: wrap(
          'Rent payment receipt',
          `You paid <strong>${amount}</strong> for <strong>${esc(propertyTitle)}</strong> on behalf of <strong>${esc(payment.tenant_name || 'a tenant')}</strong>.`
        ),
      });
    }

    await db.query('UPDATE payments SET receipts_sent_at = CURRENT_TIMESTAMP WHERE id = $1', [payment.id]);
  } catch (error) {
    const logger = require('../config/utils/logger');
    logger.warn('On-behalf rent receipt email failed (non-fatal):', error.message, { paymentId });
  }
};

// Verify rent payment
exports.verifyRentPayment = async (req, res) => {
  try {
    const { reference } = req.params;
    const userId = req.user.id;

    const paystackResponse = await axios.get(
      `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
      {
        headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` }
      }
    );

    const transaction = paystackResponse.data.data;

    if (transaction.status !== "success") {
      return res.status(400).json({
        success: false,
        message: "Payment verification failed",
        status: transaction.status
      });
    }

    const paymentResult = await db.query(
      "SELECT * FROM payments WHERE transaction_reference = $1 AND (user_id = $2 OR payer_user_id = $2)",
      [reference, userId]
    );

    if (paymentResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found"
      });
    }

    const payment = paymentResult.rows[0];

    if (payment.payment_type !== 'rent_payment') {
      return res.status(400).json({
        success: false,
        message: "Invalid rent payment reference"
      });
    }

    // Amount cross-check: Paystack returns kobo, payment.amount is NGN
    if (Math.round(Number(payment.amount) * 100) !== transaction.amount) {
      return res.status(400).json({
        success: false,
        message: "Payment amount does not match the recorded amount"
      });
    }

    const wasAlreadyCompleted = payment.payment_status === 'completed';

    await db.query(
      `UPDATE payments 
       SET payment_status = 'completed',
           completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP),
           gateway_response = $1,
           payment_channel = $3
       WHERE id = $2 AND payment_status = 'pending'`,
      [JSON.stringify(transaction), payment.id, transaction.channel]
    );

    if (!wasAlreadyCompleted) {
      await creditLandlordRentPayment({
        paymentId: payment.id,
        reference,
      });
    }

    if (!wasAlreadyCompleted) {
      // Calculate commission for rent payment
      await commissionService.processPaymentCommission(payment.id);
    }

    if (!wasAlreadyCompleted) {
      await maybeSendRentOnBehalfReceipts(payment.id);
      await notifyRentPayment(payment.id, 'completed');
    }

     res.json({
      success: true,
      message: "Rent payment successful! Landlord wallet credited as pending until clearing period ends.",
      data: {
        property_id: payment.property_id,
        amount_paid: transaction.amount / 100,
        transaction_date: transaction.paid_at
      }
    });
  } catch (error) {
    req.logger.error("Rent payment verification error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to verify rent payment"
    });
  }
};




// =====================================================
//            WALLET FUNDING VIA PAYSTACK
// =====================================================

exports.initializeWalletFunding = async (req, res) => {
  try {
    const userId = req.user.id;
    const { amount } = req.body;

    if (!amount || Number(amount) < 100) {
      return res.status(400).json({
        success: false,
        message: 'Minimum wallet funding amount is ₦100',
      });
    }

    if (!PAYSTACK_SECRET_KEY) {
      return res.status(500).json({
        success: false,
        message: 'Payment service is not configured',
      });
    }

    const userResult = await db.query(
      'SELECT email, full_name, user_type FROM users WHERE id = $1',
      [userId]
    );

    if (!userResult.rows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const user = userResult.rows[0];

    // Save a pending payment record
    const paymentResult = await db.query(
      `INSERT INTO payments
         (user_id, payment_type, amount, currency, payment_method, payment_status)
       VALUES ($1, 'wallet_funding', $2, 'NGN', 'paystack', 'pending')
       RETURNING id`,
      [userId, Number(amount)]
    );

    const paymentId = paymentResult.rows[0].id;
    const reference = buildReference('WALLET', userId, paymentId, Date.now());

    // Update reference
    await db.query(
      'UPDATE payments SET transaction_reference = $1 WHERE id = $2',
      [reference, paymentId]
    );

    // Initialize Paystack transaction
    const paystackResponse = await axios.post(
      `${PAYSTACK_BASE_URL}/transaction/initialize`,
      {
        email: requirePaymentEmail(user.email),
        amount: Math.round(Number(amount) * 100), // kobo
        reference,
        callback_url: `${FRONTEND_URL}/payment/verify-wallet-funding`,
        metadata: {
          payment_id:   paymentId,
          user_id:      userId,
          payment_type: 'wallet_funding',
          full_name:    user.full_name,
          user_type:    user.user_type,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
      }
    );

    return res.json({
      success: true,
      message: 'Wallet funding payment initialized',
      data: {
        payment_id:        paymentId,
        amount:            Number(amount),
        reference,
        authorization_url: paystackResponse.data.data.authorization_url,
        access_code:       paystackResponse.data.data.access_code,
      },
    });
  } catch (error) {
    req.logger.error('Initialize wallet funding error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to initialize wallet funding',
    });
  }
};


exports.verifyWalletFunding = async (req, res) => {
  try {
    const { reference } = req.params;
    const userId = req.user.id;

    if (!reference) {
      return res.status(400).json({ success: false, message: 'Reference is required' });
    }

    // Fetch payment record
    const paymentResult = await db.query(
      `SELECT * FROM payments
       WHERE transaction_reference = $1
         AND user_id = $2
         AND payment_type = 'wallet_funding'`,
      [reference, userId]
    );

    if (!paymentResult.rows.length) {
      return res.status(404).json({ success: false, message: 'Payment record not found' });
    }

    const payment = paymentResult.rows[0];

    // Already processed
    if (payment.payment_status === 'completed') {
      await creditWallet({
        userId,
        paymentId: payment.id,
        amount: payment.amount,
        source: 'wallet_funding',
        reference,
        description: `Wallet funding ${reference}`,
        metadata: { payment_type: 'wallet_funding' },
      });

      return res.json({
        success: true,
        message: 'Wallet already funded for this transaction',
        data: { amount: payment.amount, already_processed: true },
      });
    }

    // Verify with Paystack
    const paystackResponse = await axios.get(
      `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` } }
    );

    const transaction = paystackResponse.data.data;

    if (transaction.status !== 'success') {
      return res.status(402).json({
        success: false,
        message: 'Payment not completed yet',
        status: transaction.status,
      });
    }

    const amountPaid = Number(transaction.amount) / 100;
    const wasAlreadyCompleted = payment.payment_status === 'completed';

    // Mark payment as completed
    await db.query(
      `UPDATE payments
       SET payment_status = 'completed',
           completed_at   = COALESCE(completed_at, CURRENT_TIMESTAMP),
           gateway_response = $1,
           payment_channel = $3
       WHERE id = $2`,
      [JSON.stringify(transaction), payment.id, transaction.channel]
    );

    // Credit the wallet
    await creditWallet({
      userId,
      paymentId: payment.id,
      amount: amountPaid,
      source: 'wallet_funding',
      reference,
      description: `Wallet funding ${reference}`,
      metadata: {
        payment_type: 'wallet_funding',
        gateway_amount: amountPaid,
      },
    });

    if (!wasAlreadyCompleted) {
      // Calculate commission for wallet funding
      await commissionService.processPaymentCommission(payment.id);
      // Email the receipt once on initial completion (duplicate verify calls skip)
      sendReceiptForPayment(payment.id).catch(() => {});
    }

      return res.json({
      success: true,
      message: `₦${amountPaid.toLocaleString()} has been added to your wallet successfully!`,
      data: { amount_funded: amountPaid, reference },
    });
  } catch (error) {
    req.logger.error('Verify wallet funding error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to verify wallet funding',
    });
  }
};


// =====================================================
//               PAYMENT HISTORY
// =====================================================

exports.getPaymentHistory = async (req, res) => {
  try {
    const userId = req.user.id;
    const { payment_type, status, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    let query = `
      SELECT
        p.*,
        prop.title AS property_title,
        CASE
          WHEN p.transaction_reference LIKE '%\\_LAWYER_FEE'
            OR p.transaction_reference LIKE '%\\_AGENT_FEE'
          THEN regexp_replace(p.transaction_reference, '_(LAWYER|AGENT)_FEE$', '')
          ELSE p.transaction_reference
        END AS group_key
      FROM payments p
      LEFT JOIN properties prop ON p.property_id = prop.id
      WHERE p.user_id = $1
    `;
    let countQuery = "SELECT COUNT(*) FROM payments p WHERE p.user_id = $1";
    const params = [userId];
    const countParams = [userId];
    let paramCount = 2;

    if (payment_type) {
      query += ` AND p.payment_type = $${paramCount}`;
      countQuery += ` AND p.payment_type = $${paramCount}`;
      params.push(payment_type);
      countParams.push(payment_type);
      paramCount++;
    }

    if (status) {
      query += ` AND p.payment_status = $${paramCount}`;
      countQuery += ` AND p.payment_status = $${paramCount}`;
      params.push(status);
      countParams.push(status);
      paramCount++;
    }

    query += ` ORDER BY p.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    params.push(limit, offset);

    const result = await db.query(query, params);
    const countResult = await db.query(countQuery, countParams);

    res.json({
      success: true,
      data: result.rows,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: parseInt(countResult.rows[0].count)
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch payment history"
    });
  }
};


// Get payment details
exports.getPaymentDetails = async (req, res) => {
  try {
    const userId = req.user.id;
    const { paymentId } = req.params;

    const result = await db.query(
      `SELECT p.*, 
              prop.title AS property_title,
              prop.full_address AS property_address
       FROM payments p
       LEFT JOIN properties prop ON p.property_id = prop.id
       WHERE p.id = $1 AND p.user_id = $2`,
      [paymentId, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Payment not found"
      });
    }

    res.json({
      success: true,
      data: result.rows[0]
    });
  } catch (error) {
    res.status(500).json({
      success: false,
            message: "Failed to fetch payment details"
    });
  }
};


// Retry a pending payment – create a fresh Paystack transaction for it
exports.retryPayment = async (req, res) => {
  try {
    const userId = req.user.id;
    const { paymentId } = req.params;

    // Look up the original payment record
    const paymentResult = await db.query(
      `SELECT p.*, prop.title AS property_title
       FROM payments p
       LEFT JOIN properties prop ON p.property_id = prop.id
       WHERE p.id = $1 AND p.user_id = $2`,
      [paymentId, userId]
    );

    if (paymentResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Payment not found"
      });
    }

    const payment = paymentResult.rows[0];

    // Only allow retry of pending payments
    if (payment.payment_status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Cannot retry a payment with status "${payment.payment_status}". Only pending payments can be retried.`
      });
    }

    // Get user email for Paystack
    const userResult = await db.query(
      "SELECT email, full_name FROM users WHERE id = $1",
      [userId]
    );
    if (userResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    const user = userResult.rows[0];
    let inspectionRequest = null;

    if (payment.payment_type === 'property_inspection_fee') {
      await ensurePropertyInspectionSchema();
      const inspectionResult = await db.query(
        `SELECT application_id
         FROM property_inspection_requests
         WHERE payment_id = $1
           AND tenant_id = $2
         LIMIT 1`,
        [payment.id, userId]
      );
      inspectionRequest = inspectionResult.rows[0] || null;
    }

    // Create a new payment record for this retry attempt
    const newPaymentResult = await db.query(
      `INSERT INTO payments (user_id, payment_type, amount, currency,
                             property_id, payment_method, payment_status,
                             listing_plan_id, listing_duration_days)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)
       RETURNING id`,
      [
        userId,
        payment.payment_type,
        payment.amount,
        payment.currency || 'NGN',
        payment.property_id,
        payment.payment_method || 'paystack',
        payment.listing_plan_id || null,
        payment.listing_duration_days || null,
      ]
    );
    const newPaymentId = newPaymentResult.rows[0].id;

        // Determine callback URL and reference prefix based on payment type
    const REF_PREFIX_MAP = {
      rent_payment:       'RETRY_RENT',
      tenant_subscription:'RETRY_SUB',
      property_unlock:    'RETRY_UNLOCK',
      wallet_funding:     'RETRY_WALLET',
      landlord_listing:   'RETRY_LIST',
      property_inspection_fee: 'RETRY_INSPECTION',
    };
    const refPrefix = REF_PREFIX_MAP[payment.payment_type] || 'RETRY';
    const retryReference = buildReference(refPrefix, newPaymentId, Date.now());
    const CALLBACK_MAP = {
      rent_payment:       `${FRONTEND_URL}/payment/verify-rent`,
      tenant_subscription:`${FRONTEND_URL}/payment/verify-subscription`,
      property_unlock:    `${FRONTEND_URL}/properties/${payment.property_id || ''}`,
      wallet_funding:     `${FRONTEND_URL}/payment/verify-wallet-funding`,
      landlord_listing:   `${FRONTEND_URL}/my-properties?listing_reference=${encodeURIComponent(retryReference)}`,
      property_inspection_fee: `${FRONTEND_URL}/tenant/dashboard?inspection_reference=${encodeURIComponent(retryReference)}`,
    };
    const callbackUrl = CALLBACK_MAP[payment.payment_type] || `${FRONTEND_URL}/payment/verify-rent`;

    if (inspectionRequest?.application_id) {
      await db.query(
        `UPDATE property_inspection_requests
         SET payment_id = $1,
             status = 'pending_payment',
             updated_at = CURRENT_TIMESTAMP
         WHERE application_id = $2
           AND tenant_id = $3`,
        [newPaymentId, inspectionRequest.application_id, userId]
      );
    }

    // Initialize Paystack transaction
    const paystackResponse = await axios.post(
      `${PAYSTACK_BASE_URL}/transaction/initialize`,
      {
        email: requirePaymentEmail(user.email),
        amount: Number(payment.amount) * 100,
        reference: retryReference,
        callback_url: callbackUrl,
        metadata: {
          payment_id: newPaymentId,
          original_payment_id: payment.id,
          user_id: userId,
          property_id: payment.property_id,
          application_id: inspectionRequest?.application_id || null,
          payment_type: payment.payment_type,
          tenant_name: user.full_name,
          property_title: payment.property_title,
          plan_id: payment.listing_plan_id || null,
          duration_days: payment.listing_duration_days || null,
          featured: payment.listing_plan_id === FEATURED_LISTING_PLAN_ID,
        }
      },
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          "Content-Type": "application/json"
        }
      }
    );

    // Update the new payment with the transaction reference
    await db.query(
      "UPDATE payments SET transaction_reference = $1 WHERE id = $2",
      [paystackResponse.data.data.reference, newPaymentId]
    );

    return res.json({
      success: true,
      message: "Payment retry initialized",
      data: {
        payment_id: newPaymentId,
        original_payment_id: payment.id,
        authorization_url: paystackResponse.data.data.authorization_url,
        access_code: paystackResponse.data.data.access_code,
        reference: paystackResponse.data.data.reference,
        amount: payment.amount,
        payment_type: payment.payment_type
      }
    });
  } catch (error) {
    req.logger.error("Retry payment error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to retry payment",
      error: error.message
    });
  }
};



// =====================================================
//                 PAYSTACK WEBHOOK
// =====================================================

exports.paystackWebhook = async (req, res) => {
  const webhookLogger = req.logger || logger;

  try {
    if (!verifyPaystackSignature({
      rawBody: req.rawBody,
      signature: req.headers["x-paystack-signature"],
      secret: PAYSTACK_SECRET_KEY,
    })) {
      return res.status(401).send("Invalid signature");
    }

    const event = req.body;

    switch (event.event) {
      case "charge.success":
        if (/^(?:ARH_)?ALERT_/.test(String(event.data?.reference || ''))) {
          const alert = await require('../config/utils/propertyAlertService').completeVerifiedTenantAlertPayment(event.data.reference, event.data);
          if (alert) break;
        }
        await handleSuccessfulPayment(event.data, webhookLogger);
        break;

      case "charge.failed":
        await handleFailedPayment(event.data, webhookLogger);
        break;

      case "charge.refund":
        await handleRefundPayment(event.data, webhookLogger);
        break;

      case "transfer.success":
      case "transfer.failed":
      case "transfer.reversed":
        await handleTransferWebhook(event.event, event.data, webhookLogger);
        break;

      default:
        webhookLogger.info("Unhandled event:", event.event);
    }

    res.status(200).send("Webhook received");
  } catch (error) {
    webhookLogger.error("Webhook error:", error);
    res.status(500).send("Webhook processing failed");
  }
};


// Handle successful payment
async function handleSuccessfulPayment(data, webhookLogger) {
  try {
    if(/^ARH(?:-PP-|_PP_)/.test(String(data.reference||''))&&await require('./propertyProtectionPayments').byReference(data.reference))return;
    const reference = data.reference;
    const metadata = data.metadata || {};

    if (!reference) {
      throw new Error('Paystack success event is missing a transaction reference');
    }

    const paymentResult = await db.query(
      `SELECT id, payment_type, user_id, property_id, amount, payment_status,
              listing_plan_id, listing_duration_days
       FROM payments
       WHERE transaction_reference = $1
       LIMIT 1`,
      [reference]
    );
    const storedPayment = paymentResult.rows[0] || null;

    if (!storedPayment) {
      webhookLogger.warn('Ignoring successful Paystack event for an unknown payment', {
        reference,
      });
      return;
    }

    if (!canCompleteFromSuccessWebhook(storedPayment.payment_status)) {
      webhookLogger.info('Ignoring Paystack success event for a terminal or ineligible payment state', {
        reference,
        paymentId: storedPayment.id,
        status: storedPayment.payment_status,
      });
      return;
    }

    if (!amountMatchesStoredPayment(storedPayment.amount, data.amount)) {
      webhookLogger.error('Blocked Paystack fulfillment because the amount did not match', {
        reference,
        paymentId: storedPayment.id,
      });
      return;
    }

    if (
      metadata.payment_type &&
      storedPayment.payment_type &&
      metadata.payment_type !== storedPayment.payment_type
    ) {
      webhookLogger.error('Blocked Paystack fulfillment because the payment type did not match', {
        reference,
        paymentId: storedPayment.id,
      });
      return;
    }

    if (
      metadata.user_id &&
      storedPayment.user_id &&
      Number(metadata.user_id) !== Number(storedPayment.user_id)
    ) {
      webhookLogger.error('Blocked Paystack fulfillment because the user did not match', {
        reference,
        paymentId: storedPayment.id,
      });
      return;
    }

    const wasAlreadyCompleted = storedPayment.payment_status === 'completed';

    const updateResult = await db.query(
      `UPDATE payments 
       SET payment_status = 'completed',
           completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP),
           gateway_response = $1,
           payment_channel = $3
       WHERE id = $2
         AND payment_status = 'pending'
       RETURNING id, payment_type, user_id, amount`,
      [JSON.stringify(data), storedPayment.id, data.channel]
    );

    const completedPayment = updateResult.rows[0] || null;
    if (!completedPayment) {
      if (
        storedPayment.payment_status === 'completed' &&
        storedPayment.payment_type === 'agent_access_fee'
      ) {
        await activateListingAssistancePayment(storedPayment.id);
        return;
      }
      webhookLogger.info('Ignoring Paystack success event for a payment that became refunded', {
        reference,
        paymentId: storedPayment.id,
      });
      return;
    }
    const paymentId = completedPayment.id;
    if (completedPayment.payment_type === 'agent_access_fee') {
      await activateListingAssistancePayment(paymentId);
    }

    // On-behalf rent receipts (idempotent) — never fail the webhook.
    try {
      await maybeSendRentOnBehalfReceipts(paymentId);
      await notifyRentPayment(paymentId, 'completed');
    } catch {
      // Best-effort.
    }

    // Foreign-card adjustment for local-rate registrations: mark the pending
    // registration as having paid the black-market conversion + $5 fee.
    if (reference.endsWith('_FOREIGN_CARD')) {
      const baseReference = reference.slice(0, -'_FOREIGN_CARD'.length);
      await db.query(
        `UPDATE tenant_registration_payments
         SET foreign_card_adjustment_paid_at = CURRENT_TIMESTAMP
         WHERE transaction_reference = $1`,
        [baseReference]
      );
    }


    if (metadata.payment_type === "tenant_subscription") {
      const expiry = new Date();
      expiry.setDate(expiry.getDate() + (metadata.duration_days || 30));

      await db.query(
        `UPDATE users 
         SET subscription_active = TRUE,
             subscription_expires_at = $1
         WHERE id = $2`,
        [expiry, metadata.user_id]
      );
    }

    if (storedPayment.payment_type === "landlord_listing") {
      const planId =
        storedPayment.listing_plan_id ||
        metadata.plan_id ||
        (normalizeFeaturedFlag(metadata.featured) ? FEATURED_LISTING_PLAN_ID : null);
      const days = storedPayment.listing_duration_days || metadata.duration_days || 30;
      const featured = planId === FEATURED_LISTING_PLAN_ID;

      const applied = await applyListingPlanToProperty(db, {
        planId,
        propertyId: storedPayment.property_id,
        userId: storedPayment.user_id,
        days,
        paymentId,
      });

      if (!applied && storedPayment.property_id) {
        await db.query(
          `UPDATE payments
              SET payment_status = 'pending',
                  completed_at = NULL,
                  gateway_response = NULL,
                  payment_channel = NULL
            WHERE id = $1 AND payment_status = 'completed'`,
          [paymentId]
        );
        webhookLogger.error('Listing payment could not apply the property entitlement; returned the payment to pending', {
          reference,
          paymentId,
          propertyId: storedPayment.property_id,
          userId: storedPayment.user_id,
          featured,
        });
        return;
      }
    }

    if (metadata.payment_type === "property_unlock") {
      await ensurePropertyUnlockSchema();

      await db.query(
        `INSERT INTO tenant_property_unlocks (
           tenant_id, property_id, payment_id, transaction_reference
         )
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, property_id)
         DO UPDATE SET
           payment_id = EXCLUDED.payment_id,
           transaction_reference = EXCLUDED.transaction_reference,
           unlocked_at = CURRENT_TIMESTAMP`,
        [metadata.user_id, metadata.property_id, paymentId, reference]
      );
    }

    if (metadata.payment_type === 'property_inspection_fee') {
      await ensurePropertyInspectionSchema();

      await db.query(
        `UPDATE property_inspection_requests
         SET status = CASE
               WHEN status = 'pending_payment' THEN 'paid'
               ELSE status
             END,
             paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP),
             updated_at = CURRENT_TIMESTAMP
         WHERE payment_id = $1
            OR (
              tenant_id = $2
              AND application_id = $3
              AND status = 'pending_payment'
            )`,
        [paymentId, metadata.user_id, metadata.application_id]
      );
    }

    if (metadata.payment_type === 'lawyer_directory_unlock') {
      await ensureLawyerDirectoryUnlockSchema();

      await db.query(
        `INSERT INTO lawyer_directory_unlocks (
           user_id, payment_id, transaction_reference
         )
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id)
         DO UPDATE SET
           payment_id = EXCLUDED.payment_id,
           transaction_reference = EXCLUDED.transaction_reference,
           unlocked_at = CURRENT_TIMESTAMP`,
        [metadata.user_id, paymentId, reference]
      );
    }
    
    if (metadata.payment_type === "wallet_funding") {
      await creditWallet({
        userId: completedPayment?.user_id,
        paymentId,
        amount: data.amount / 100,
        source: 'wallet_funding',
        reference,
        description: `Wallet funding ${reference}`,
        metadata: {
          payment_type: 'wallet_funding',
          gateway_amount: data.amount / 100,
        },
      });
    }

    if (metadata.payment_type === 'rent_payment' && paymentId) {
      await creditLandlordRentPayment({
        paymentId,
        reference,
      });
    }

    if (
      paymentId &&
      [
        'tenant_subscription',
        'tenant_multiple_property_subscription',
        'landlord_listing',
        'property_unlock',
        'rent_payment',
        'wallet_funding',
      ].includes(metadata.payment_type)
    ) {
      await commissionService.processPaymentCommission(paymentId);
    }

    // Email the receipt once on initial completion (duplicate webhooks must not double-email)
    if (!wasAlreadyCompleted) {
      sendReceiptForPayment(paymentId).catch(() => {});
    }

    webhookLogger.info("Webhook payment processed:", reference);
  } catch (error) {
    webhookLogger.error("Webhook success handler error:", error);
    throw error;
  }
}

async function activateListingAssistancePayment(paymentId) {
  const assistanceRequest = await db.query(
    `SELECT id FROM landlord_listing_assistance_requests
     WHERE payment_id = $1 AND status = 'awaiting_payment'
     LIMIT 1`,
    [paymentId]
  );
  if (!assistanceRequest.rows[0]) return;

  const { createListingAssistanceService } = require('./listingAssistanceService');
  const service = createListingAssistanceService({ db, notify: createNotification });
  await service.activatePaidRequest(paymentId);
}

async function handleTransferWebhook(eventName, data, webhookLogger) {
  try {
    const reference = data?.reference;
    if (!reference) return;

    // LEGACY compatibility: accept ARH_AGW_ (new) and AGW_ (historical).
    if (matchesPrefix(reference, 'AGW')) {
      let status = 'pending';
      if (eventName === 'transfer.success') status = 'success';
      else if (eventName === 'transfer.failed') status = 'failed';
      else if (eventName === 'transfer.reversed') status = 'reversed';

      await AgentWithdrawalService.reconcilePaystackTransfer(reference, status, data);
      return;
    }

    // LEGACY compatibility: accept ARH_WLW_ (new) and WLW_ (historical).
    if (matchesPrefix(reference, 'WLW')) {
      const result = await db.query(
        `SELECT id, user_id, amount, bank_name, account_number, account_name
         FROM withdrawal_requests WHERE paystack_transfer_reference = $1 LIMIT 1`,
        [reference]
      );

      if (!result.rows.length) return;
      const withdrawal = result.rows[0];

      if (eventName === 'transfer.success') {
        // Claim + wallet settlement run in ONE transaction so a crash between
        // them cannot leave a claimed/settled state with an unsettled wallet.
        let claimedId = null;
        const client = await db.connect();
        try {
          await client.query('BEGIN');

          const claimed = await client.query(
            `UPDATE withdrawal_requests
             SET status = 'processed', processed_at = CURRENT_TIMESTAMP,
                 paystack_transfer_status = 'success', paystack_last_response = $1, updated_at = CURRENT_TIMESTAMP
             WHERE id = $2 AND paystack_transfer_status NOT IN ('success', 'reversed')
             RETURNING id`,
            [JSON.stringify(data), withdrawal.id]
          );

          if (claimed.rows.length) {
            claimedId = claimed.rows[0].id;
            const settled = await settleWalletPayout({ userId: withdrawal.user_id, amount: withdrawal.amount, executor: client });
            if (!settled) {
              await client.query(
                `UPDATE wallets SET balance = balance - $1, updated_at = CURRENT_TIMESTAMP
                 WHERE user_id = $2 AND balance >= $1`,
                [withdrawal.amount, withdrawal.user_id]
              );
            }
          }

          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }

        if (!claimedId) return;

        // Email the tenant/landlord a payout receipt
        sendUserPayoutReceipt({
          userId: withdrawal.user_id,
          withdrawalId: withdrawal.id,
          amount: withdrawal.amount,
          bankName: withdrawal.bank_name,
          accountNumber: withdrawal.account_number,
          accountName: withdrawal.account_name,
          reference,
        }).catch(() => {});
        return;
      }

      if (eventName === 'transfer.failed' || eventName === 'transfer.reversed') {
        const failureReason = data?.failure_reason || data?.reason || 'Transfer failed';
        const nextStatus = eventName === 'transfer.failed' ? 'failed' : 'reversed';

        // A reversal may follow a prior success; a failed event only finalises a
        // pending transfer and must never downgrade a settled/reversed one.
        const guard = eventName === 'transfer.reversed'
          ? `paystack_transfer_status <> 'reversed'`
          : `paystack_transfer_status NOT IN ('success', 'failed', 'reversed')`;

        let claimedId = null;
        const client = await db.connect();
        try {
          await client.query('BEGIN');

          const claimed = await client.query(
            `UPDATE withdrawal_requests
             SET status = 'pending',
                 paystack_transfer_status = $1,
                 paystack_last_response = $2,
                 payout_failed_reason = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $4 AND ${guard}
             RETURNING id`,
            [nextStatus, JSON.stringify(data), failureReason, withdrawal.id]
          );

          if (claimed.rows.length) {
            claimedId = claimed.rows[0].id;
            const released = await releaseWalletReservation({ userId: withdrawal.user_id, amount: withdrawal.amount, executor: client });
            if (!released) {
              await client.query(
                `UPDATE wallets SET balance = balance + $1, updated_at = CURRENT_TIMESTAMP
                 WHERE user_id = $2`,
                [withdrawal.amount, withdrawal.user_id]
              );
            }
          }

          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }

        if (!claimedId) return;

        // Notify the customer that the payout failed and funds were returned
        sendUserPayoutReceipt({
          userId: withdrawal.user_id,
          withdrawalId: withdrawal.id,
          amount: withdrawal.amount,
          bankName: withdrawal.bank_name,
          accountNumber: withdrawal.account_number,
          accountName: withdrawal.account_name,
          reference,
          status: nextStatus,
          note: `${failureReason}. The amount has been returned to your wallet.`,
        }).catch(() => {});
      }
      return;
    }

    // LEGACY compatibility: accept ARH_SAW_ (new) and SAW_ (historical).
    if (matchesPrefix(reference, 'SAW')) {
      const result = await db.query(
        `SELECT id, admin_id, amount, bank_name, account_number, account_name, commissions_snapshot, requested_at
         FROM admin_withdrawals WHERE paystack_transfer_reference = $1 LIMIT 1`,
        [reference]
      );

      if (!result.rows.length) return;
      const withdrawal = result.rows[0];

      if (eventName === 'transfer.success') {
        let claimedId = null;
        const client = await db.connect();
        try {
          await client.query('BEGIN');

          const claimed = await client.query(
            `UPDATE admin_withdrawals
             SET status = 'processed',
                 processed_at = CURRENT_TIMESTAMP,
                 paystack_transfer_status = 'success',
                 paystack_last_response = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $2 AND paystack_transfer_status NOT IN ('success', 'reversed')
             RETURNING id`,
            [JSON.stringify(data), withdrawal.id]
          );

          if (claimed.rows.length) {
            claimedId = claimed.rows[0].id;

            // Mark pending commissions covered by this withdrawal as paid
            try {
              let snapshotItems = withdrawal.commissions_snapshot;
              if (typeof snapshotItems === 'string') {
                try { snapshotItems = JSON.parse(snapshotItems); } catch (_) { snapshotItems = []; }
              }
              if (Array.isArray(snapshotItems) && snapshotItems.length > 0) {
                const commissionIds = snapshotItems
                  .map((item) => Number(item.id))
                  .filter((id) => Number.isInteger(id) && id > 0);
                if (commissionIds.length > 0) {
                  await client.query(
                    `UPDATE admin_commissions
                     SET status = 'paid', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                     WHERE id = ANY($1::int[]) AND status = 'pending'`,
                    [commissionIds]
                  );
                } else {
                  await client.query(
                    `UPDATE admin_commissions
                     SET status = 'paid', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                     WHERE admin_id = $1 AND status = 'pending' AND created_at <= $2`,
                    [withdrawal.admin_id, withdrawal.requested_at || new Date()]
                  );
                }
              } else {
                await client.query(
                  `UPDATE admin_commissions
                   SET status = 'paid', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                   WHERE admin_id = $1 AND status = 'pending' AND created_at <= $2`,
                  [withdrawal.admin_id, withdrawal.requested_at || new Date()]
                );
              }
            } catch (commErr) {
              logger.error('Failed to mark admin_commissions as paid upon transfer.success', { error: commErr.message });
            }
          }

          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }

        if (!claimedId) return;

        // Email the admin a payout receipt with itemized commissions
        sendAdminPayoutReceipt({
          adminId: withdrawal.admin_id,
          withdrawalId: withdrawal.id,
          amount: withdrawal.amount,
          bankName: withdrawal.bank_name,
          accountNumber: withdrawal.account_number,
          accountName: withdrawal.account_name,
          reference,
          snapshot: withdrawal.commissions_snapshot || null,
        }).catch(() => {});
        return;
      }

      if (eventName === 'transfer.failed' || eventName === 'transfer.reversed') {
        const failureReason = data?.failure_reason || data?.reason || 'Transfer failed';
        const nextStatus = eventName === 'transfer.failed' ? 'failed' : 'reversed';

        const guard = eventName === 'transfer.reversed'
          ? `paystack_transfer_status <> 'reversed'`
          : `paystack_transfer_status NOT IN ('success', 'failed', 'reversed')`;

        let claimedId = null;
        const client = await db.connect();
        try {
          await client.query('BEGIN');

          const claimed = await client.query(
            `UPDATE admin_withdrawals
             SET status = 'pending',
                 paystack_transfer_status = $1,
                 paystack_last_response = $2,
                 payout_failed_reason = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $4 AND ${guard}
             RETURNING id`,
            [nextStatus, JSON.stringify(data), failureReason, withdrawal.id]
          );

          if (claimed.rows.length) {
            claimedId = claimed.rows[0].id;
            await client.query(
              `UPDATE users
               SET admin_wallet_balance = admin_wallet_balance + $1
               WHERE id = $2`,
              [withdrawal.amount, withdrawal.admin_id]
            );
          }

          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }

        if (!claimedId) return;

        // Notify the admin that the payout failed and funds were returned
        sendAdminPayoutReceipt({
          adminId: withdrawal.admin_id,
          withdrawalId: withdrawal.id,
          amount: withdrawal.amount,
          bankName: withdrawal.bank_name,
          accountNumber: withdrawal.account_number,
          accountName: withdrawal.account_name,
          reference,
          status: nextStatus,
          note: `${failureReason}. The amount has been returned to your admin wallet.`,
          snapshot: withdrawal.commissions_snapshot || null,
        }).catch(() => {});
      }
      return;
    }
  } catch (error) {
    webhookLogger.error('Transfer webhook handler error:', error);
    throw error;
  }
}


// Handle refunded payment
async function handleRefundPayment(data, webhookLogger) {
  try {
    const reference = data.reference;
    const paymentResult = await db.query(
      `UPDATE payments
       SET payment_status = 'refunded',
           gateway_response = $1
       WHERE transaction_reference = $2
       RETURNING id`,
      [JSON.stringify(data), reference]
    );

    if (paymentResult.rows.length > 0) {
      const paymentId = paymentResult.rows[0].id;
      await commissionService.clawbackCommissionsForPayment(paymentId, 'payment_refunded');
      try {
        const spokenNotificationService = require('../config/utils/spokenNotificationService');
        await spokenNotificationService.cancelSpokenEventsForSource({ sourceType: 'payment', sourceId: paymentId });
      } catch (spokenError) {
        webhookLogger.error(`Spoken payment success cancellation error: ${spokenError.message}`);
      }
    }

    webhookLogger.info("Payment refunded:", reference);
  } catch (error) {
    webhookLogger.error("Webhook refund handler error:", error);
    throw error;
  }
}

// Handle failed payment
async function handleFailedPayment(data, webhookLogger) {
  try {
    const reference = data.reference;

    const paymentResult = await db.query(
      `UPDATE payments 
       SET payment_status = 'failed',
           gateway_response = $1
       WHERE transaction_reference = $2
       RETURNING id, user_id, amount, payment_type`,
      [JSON.stringify(data), reference]
    );

    if (paymentResult.rows.length > 0) {
      const payment = paymentResult.rows[0];
      await commissionService.clawbackCommissionsForPayment(payment.id, 'payment_failed');
      try {
        const spokenNotificationService = require('../config/utils/spokenNotificationService');
        await spokenNotificationService.cancelSpokenEventsForSource({ sourceType: 'payment', sourceId: payment.id });
      } catch (spokenError) {
        webhookLogger.error(`Spoken payment success cancellation error: ${spokenError.message}`);
      }

      try {
        const userRes = await db.query('SELECT full_name, email FROM users WHERE id = $1', [payment.user_id]);
        if (userRes.rows.length > 0 && userRes.rows[0].email) {
          const user = userRes.rows[0];
          const { sendEmail } = require('../config/utils/mailer');
          const reason = data?.gateway_response || data?.message || 'Transaction could not be completed by your bank/card issuer.';
          await sendEmail({
            to: user.email,
            subject: 'Payment Failed - Amana RentalHub NG',
            html: `
              <div style="font-family: sans-serif; line-height: 1.6; max-width: 560px; margin: 0 auto; color: #111827;">
                <h3 style="color: #dc2626; margin-top: 0;">Payment Not Completed</h3>
                <p>Hello ${user.full_name || 'there'},</p>
                <p>Your payment attempt of <strong>₦${Number(payment.amount || 0).toLocaleString()}</strong> (${payment.payment_type?.replace(/_/g, ' ') || 'Payment'}) with reference <strong>${reference}</strong> was not successful.</p>
                <div style="padding: 12px 16px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; font-size: 14px; color: #991b1b; margin: 16px 0;">
                  <strong>Reason:</strong> ${reason}
                </div>
                <p style="font-size: 13px; color: #64748b;">No funds were deducted from your account. You can retry the payment anytime from your Amana RentalHub dashboard on web or mobile.</p>
              </div>
            `,
          });
        }
      } catch (notifyErr) {
        // Non-blocking notification
      }
    }

    // Registration payments live in tenant_registration_payments (no `payments`
    // row exists yet). Mark the pending row failed and email the registrant a
    // secure resume link so they can retry exactly where they stopped.
    // LEGACY compatibility: accept ARH_REGPAY_ (new) and REGPAY_ (historical).
    if (reference && matchesPrefix(reference, 'REGPAY')) {
      const regResult = await db.query(
        `UPDATE tenant_registration_payments
         SET payment_status = 'failed',
             gateway_response = $1
         WHERE transaction_reference = $2
           AND payment_status = 'pending'
         RETURNING id, email, full_name`,
        [JSON.stringify(data), reference]
      );

      if (regResult.rows.length > 0) {
        const row = regResult.rows[0];
        const { sendCompleteRegistrationEmail } = require('../config/utils/emailService');
        await sendCompleteRegistrationEmail({
          email: row.email,
          fullName: row.full_name,
          reference,
          subject: 'Your Registration Payment Failed — Resume on Amana RentalHub NG',
          message:
            'We could not complete your registration payment (this may happen during a network/bank interruption). Nothing was charged to your card or account.',
        });
      }
    }

    webhookLogger.info("Payment failed:", reference);
  } catch (error) {
    webhookLogger.error("Webhook failure handler error:", error);
    throw error;
  }
}



// =====================================================
//             BANK ACCOUNT VERIFICATION
// =====================================================

exports.getBanks = async (_req, res) => {
  try {
    const banks = await fetchBanksFromPaystack(false);

    return res.json({
      success: true,
      data: banks,
      meta: {
        cached: true,
        count: banks.length,
      },
    });
  } catch (error) {
    req.logger.error('Get banks error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch banks',
    });
  }
};

exports.refreshBankCache = async (_req, res) => {
  try {
    const banks = await fetchBanksFromPaystack(true);

    return res.json({
      success: true,
      message: 'Bank list refreshed successfully',
      data: banks,
      meta: {
        refreshed_at: new Date().toISOString(),
        count: banks.length,
      },
    });
  } catch (error) {
    req.logger.error('Refresh bank cache error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to refresh banks',
    });
  }
};

// A NUBAN number is unique per bank, not globally — 8030601238 can be a real account
// at OPay AND PalmPay AND Moniepoint at once. Resolving against one bank therefore
// fails (or worse, mismatches) for a perfectly valid account. This sweeps the bank
// list and returns every bank where the number resolves, so the person can pick the
// one they actually use. We only ever suggest; we never auto-choose.
const ACCOUNT_SWEEP_LIMIT = 4;          // sweeps per user per hour (each costs many API calls)
const ACCOUNT_SWEEP_WINDOW_MS = 60 * 60 * 1000;
const ACCOUNT_SWEEP_CONCURRENCY = 8;
const ACCOUNT_SWEEP_MAX_MATCHES = 6;
const ACCOUNT_SWEEP_BUDGET_MS = 9000;
const accountSweepQuota = new Map();
const accountSweepCache = new Map();   // account_number -> { at, matches }

exports.resolveAccountAcrossBanks = async (req, res) => {
  try {
    const accountNumber = String(req.body?.account_number || '').trim();
    if (!/^\d{10}$/.test(accountNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Enter a valid 10-digit account number',
      });
    }

    if (!PAYSTACK_SECRET_KEY) {
      return res.status(500).json({ success: false, message: 'Payment service is not configured' });
    }

    // A repeat lookup of the same number inside the window is free.
    const cached = accountSweepCache.get(accountNumber);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      return res.json({ success: true, data: { account_number: accountNumber, matches: cached.matches, cached: true } });
    }

    const now = Date.now();
    const quota = accountSweepQuota.get(req.user.id) || { count: 0, resetAt: 0 };
    if (quota.resetAt <= now) {
      accountSweepQuota.set(req.user.id, { count: 0, resetAt: now + ACCOUNT_SWEEP_WINDOW_MS });
    } else if (quota.count >= ACCOUNT_SWEEP_LIMIT) {
      return res.status(429).json({
        success: false,
        message: 'Too many account lookups. Pick your bank manually, or try again later.',
      });
    }
    quota.count += 1;
    accountSweepQuota.set(req.user.id, quota);

    const banks = await fetchBanksFromPaystack(false);
    const startedAt = Date.now();
    const matches = [];

    for (let i = 0; i < banks.length; i += ACCOUNT_SWEEP_CONCURRENCY) {
      if (matches.length >= ACCOUNT_SWEEP_MAX_MATCHES) break;
      if (Date.now() - startedAt > ACCOUNT_SWEEP_BUDGET_MS) break;

      const batch = banks.slice(i, i + ACCOUNT_SWEEP_CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (bank) => {
          try {
            const response = await axios.get(
              `${PAYSTACK_BASE_URL}/bank/resolve?account_number=${accountNumber}&bank_code=${bank.code}`,
              {
                headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` },
                timeout: 6000,
              }
            );
            const accountName = response.data?.data?.account_name;
            if (response.data?.status === true && accountName) {
              return { bank_code: String(bank.code), bank_name: bank.name, account_name: String(accountName) };
            }
          } catch {
            // A number that does not exist at this bank is the normal case — skip it.
          }
          return null;
        })
      );

      for (const match of results) {
        if (match && !matches.some((m) => m.bank_code === match.bank_code)) {
          matches.push(match);
        }
      }
    }

    if (matches.length) {
      accountSweepCache.set(accountNumber, { at: Date.now(), matches });
    }

    return res.json({
      success: true,
      data: { account_number: accountNumber, matches, cached: false },
    });
  } catch (error) {
    req.logger?.error?.('Account sweep failed:', error.message);
    return res.status(500).json({ success: false, message: 'Could not look up this account number' });
  }
};

exports.verifyBankAccount = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        success: false, 
        errors: errors.array() 
      });
    }

    // Per-user quota — prevents using this endpoint as an account-name
    // enumeration oracle (each call also costs a paid Paystack API request).
    const ACCOUNT_LOOKUP_LIMIT = 30;
    const ACCOUNT_LOOKUP_WINDOW_MS = 60 * 60 * 1000;
    const now = Date.now();
    const quotaKey = req.user.id;
    const quota = (accountLookupQuota.get(quotaKey) || { count: 0, resetAt: 0 });
    if (quota.resetAt <= now) {
      accountLookupQuota.set(quotaKey, { count: 0, resetAt: now + ACCOUNT_LOOKUP_WINDOW_MS });
    } else if (quota.count >= ACCOUNT_LOOKUP_LIMIT) {
      return res.status(429).json({
        success: false,
        message: 'Too many account verification attempts. Please try again later.',
      });
    }
    quota.count += 1;
    accountLookupQuota.set(quotaKey, quota);

    const { bank_code, bank_name, account_number } = req.body;
    
    if (!PAYSTACK_SECRET_KEY) {
      return res.status(500).json({
        success: false,
        message: 'Payment service is not configured'
      });
    }

    const banks = await fetchBanksFromPaystack(false);
    const normalizedBankCode = String(bank_code || '').trim();
    const normalizedBankName = String(bank_name || '').trim().toLowerCase();
    if (!normalizedBankCode && !normalizedBankName) {
      return res.status(400).json({
        success: false,
        message: 'Bank code or bank name is required',
      });
    }

    const bank = normalizedBankCode
      ? banks.find(b => String(b.code) === normalizedBankCode)
      : banks.find(b =>
          b.name.toLowerCase().includes(normalizedBankName) ||
          normalizedBankName.includes(b.name.toLowerCase())
        );

    if (!bank) {
      return res.status(400).json({
        success: false,
        message: 'Bank not found. Please select a valid bank from the list.'
      });
    }

    // Now verify the account number with Paystack
    const verifyResponse = await axios.get(
      `${PAYSTACK_BASE_URL}/bank/resolve?account_number=${account_number}&bank_code=${bank.code}`,
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json'
        }
      }
    );

    if (verifyResponse.data.status === true) {
      return res.json({
        success: true,
        message: 'Account verified successfully',
        data: {
          account_name: verifyResponse.data.data.account_name,
          account_number: verifyResponse.data.data.account_number,
          bank_code: bank.code,
          bank_name: bank.name
        }
      });
    } else {
      return res.status(400).json({
        success: false,
        message: 'Unable to verify account. Please check the account number and try again.'
      });
    }
  } catch (error) {
    req.logger.error('Bank account verification error:', error);
    
    // Handle specific Paystack errors
    if (error.response) {
      const paystackError = error.response.data;
      
      if (paystackError.message === 'Invalid bank code') {
        return res.status(400).json({
          success: false,
          message: 'Invalid bank selected. Please choose a valid bank from the list.'
        });
      }
      
      if (paystackError.message === 'Account number could not be resolved') {
        return res.status(400).json({
          success: false,
          message: 'Account number could not be verified. Please check the account number and try again.'
        });
      }
      
      return res.status(400).json({
        success: false,
        message: paystackError.message || 'Failed to verify account. Please try again.'
      });
    }
    
    return res.status(500).json({
      success: false,
      message: 'Failed to verify account. Please try again later.'
    });
  }
};

module.exports = exports;
