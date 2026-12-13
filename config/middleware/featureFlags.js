const logger = require('../utils/logger');
const jwt = require('jsonwebtoken');
const db = require('./database');
const {
  evaluateRegistrationAccess,
  isGlobalRegistrationEnabled,
} = require('../utils/registrationAccess');
const { getAuthTokenFromRequest } = require('../utils/authCookies');
const { getSessionTokenIdentity } = require('../utils/sessionToken');

const DEFAULT_FEATURE_FLAGS = [
  {
    key: 'allow_applications',
    enabled: true,
    description: 'Allow tenants to submit applications.',
  },
  {
    key: 'allow_property_posting',
    enabled: true,
    description: 'Allow landlords to create new property listings.',
  },
  {
    key: 'require_property_ownership_verification',
    enabled: false,
    description: 'Hide public listings until the landlord\'s ownership document is verified. Existing listings are grandfathered when the gate is switched on.',
  },
  {
    key: 'allow_registration',
    enabled: true,
    description: 'Master switch for all registration. When off, tenant and landlord registration are disabled.',
  },
  {
    key: 'allow_tenant_registration',
    enabled: true,
    description: 'Allow tenant registration when the master registration switch is on.',
  },
  {
    key: 'allow_landlord_registration',
    enabled: true,
    description: 'Allow landlord registration when the master registration switch is on.',
  },
  {
    key: 'maintenance_mode',
    enabled: false,
    description: 'Restrict the platform to super admin access only.',
  },
  {
    key: 'nin_number',
    enabled: true,
    description: 'Require and allow NIN collection for local registrations.',
  },
  {
    key: 'passport_number',
    enabled: true,
    description: 'Require and allow passport collection for foreign registrations.',
  },
  {
    key: 'diaspora_registration',
    enabled: false,
    description: 'Allow foreign (diaspora) registrations with international passport verification and USD pricing.',
  },
  {
    key: 'diaspora_registration_payment',
    enabled: false,
    description: 'Require a USD-quoted registration payment before diaspora account creation.',
  },
  {
    key: 'diaspora_require_foreign_card',
    enabled: false,
    description: 'Reject diaspora registration payments funded by Nigerian-issued cards (default: review flag only).',
  },
  {
    key: 'tenant_registration_payment',
    enabled: false,
    description: 'Require ₦3,000 payment before tenant account creation.',
  },
  {
    key: 'landlord_registration_payment',
    enabled: false,
    description: 'Require N5,000 payment before landlord account creation.',
  },
  {
    key: 'property_alert_payment',
    enabled: false,
    description: 'Require N5,000 payment before processing "Notify me when available" requests.',
  },
  {
    key: 'ads_enabled',
    enabled: true,
    description: 'Show Super Admin managed ads on Home, Dashboard, and Properties pages.',
  },
  {
    key: 'tenant_landlord_referrals',
    enabled: true,
    description: 'Allow tenants and landlords to earn N1,000 subscription credit for successful referral registrations.',
  },
  {
    key: 'survey_public_enabled',
    enabled: false,
    description: 'Show the public market-research survey link (rentalhub.com.ng/survey) on the site footer.',
  },
  {
    key: 'survey_location_gate',
    enabled: false,
    description: 'Require respondents to be physically inside the allowed survey area (real-time device location, no VPNs) before they can take the survey.',
  },
  {
    key: 'local_rate_ip_check',
    enabled: true,
    description: 'Block the local (₦) registration rate for payments coming from foreign IPs or VPN/proxy connections — they must register as diaspora (USD) instead.',
  },
  {
    key: 'voice_geo_routing',
    enabled: false,
    description: 'Route toll-free support calls by the caller\'s jurisdiction (LGA -> state -> super support). OFF keeps the single national super-support queue.',
  },
];

let featureFlagsReady = false;

const syncDefaultFeatureFlags = async () => {
  await Promise.all(
    DEFAULT_FEATURE_FLAGS.map((flag) =>
      db.query(
        `INSERT INTO feature_flags (key, enabled, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (key)
         DO UPDATE SET description = EXCLUDED.description`,
        [flag.key, flag.enabled, flag.description]
      )
    )
  );
};

const ensureFeatureFlagsTable = async (options = {}) => {
  const { syncDefaults = false } = options;
  let shouldSyncDefaults = syncDefaults;

  if (!featureFlagsReady) {
    await db.query(`
      CREATE TABLE IF NOT EXISTS feature_flags (
        key VARCHAR(100) PRIMARY KEY,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        description TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    featureFlagsReady = true;
    shouldSyncDefaults = true;
  }

  if (shouldSyncDefaults) {
    await syncDefaultFeatureFlags();
    await migrateLegacyRegistrationFlags();
  }
};

const migrateLegacyRegistrationFlags = async () => {
  await db.query(`
    INSERT INTO feature_flags (key, enabled, description)
    SELECT
      'allow_tenant_registration',
      enabled,
      'Allow new tenants to register.'
    FROM feature_flags
    WHERE key = 'allow_registration'
    ON CONFLICT (key) DO NOTHING
  `);

  await db.query(`
    INSERT INTO feature_flags (key, enabled, description)
    SELECT
      'allow_landlord_registration',
      enabled,
      'Allow new landlords to register.'
    FROM feature_flags
    WHERE key = 'allow_registration'
    ON CONFLICT (key) DO NOTHING
  `);
};

const loadFeatureFlagsMap = async () => {
  await ensureFeatureFlagsTable();

  const defaults = Object.fromEntries(
    DEFAULT_FEATURE_FLAGS.map((flag) => [flag.key, flag.enabled])
  );

  const { rows } = await db.query(`SELECT key, enabled FROM feature_flags`);

  return {
    ...defaults,
    ...Object.fromEntries(rows.map((row) => [row.key, row.enabled])),
  };
};

let publicFlagsInFlight = null;
const getFeatureFlagsMap = ({ coalesce = false } = {}) => {
  if (!coalesce) return loadFeatureFlagsMap();
  if (publicFlagsInFlight) return publicFlagsInFlight;
  const work = loadFeatureFlagsMap().finally(() => {
    if (publicFlagsInFlight === work) publicFlagsInFlight = null;
  });
  publicFlagsInFlight = work;
  return work;
};
const attachUserFromToken = async (req) => {
  if (req.user?.user_type) return;

  const token = getAuthTokenFromRequest(req);

  if (!token || !process.env.JWT_SECRET) return;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const identity = getSessionTokenIdentity(decoded);
    const sessions = require('../../services/webAuthSessions');
    if (decoded.sid) await sessions.getService().validateAccess(decoded,sessions.tabId(req),{ req });
    else if (!sessions.nativeRequest(req)) return;
    req.user = {
      ...(req.user || {}),
      id: identity.userId,
      user_type: identity.userType,
      // Token-derived only: authenticate must still load and validate the row.
      _tokenOnly: true,
    };
  } catch {
    // Ignore invalid tokens here; auth middleware will handle protected routes.
  }
};

const isMaintenanceBypassRoute = (req) => {
  const path = req.path || '';

  const allowedExactRoutes = [
    '/auth/login',
    '/auth/me',
    '/auth/session',
    '/auth/refresh',
    '/auth/refresh-token',
    '/admin/seo/google/callback',
  ];

  if (allowedExactRoutes.includes(path)) {
    return true;
  }

  // Allow super admin feature flag endpoints so super admin can turn maintenance off again.
  if (
    path.includes('/feature-flags') ||
    path.includes('/system/flags') ||
    path.includes('/admin/flags') ||
    path.includes('/super-admin/flags')
  ) {
    return true;
  }

  return false;
};

const enforceFlags = async (req, res, next) => {
  try {
    await attachUserFromToken(req);

    const anonymousPropertyRead = req.method === 'GET' && !req.user && !req.headers?.authorization && !req.headers?.cookie &&
      ['/properties/browse', '/properties/search', '/properties/featured'].includes(String(req.path || '').replace(/\/$/, ''));
    const flags = await getFeatureFlagsMap({ coalesce: anonymousPropertyRead });
    if (anonymousPropertyRead) req.propertyReadFeatureFlags = flags;

    if (
      flags.maintenance_mode &&
      req.user?.user_type !== 'super_admin' &&
      !isMaintenanceBypassRoute(req)
    ) {
      return res.status(503).json({
        message: 'System under maintenance. Please come back in a few hours.',
      });
    }

    const isDirectRegistrationRequest =
      req.method === 'POST' && req.path === '/auth/register';
    const isRegistrationPaymentInitRequest =
      req.method === 'POST' &&
      (
        req.path === '/auth/register/payment' ||
        req.path === '/auth/register/tenant-payment'
      );

    if (isDirectRegistrationRequest || isRegistrationPaymentInitRequest) {
      const body = req.body || {};
      const registrationUserType = String(body.user_type || '').trim().toLowerCase();

      if (!['tenant', 'landlord'].includes(registrationUserType)) {
        return res.status(400).json({ message: 'Registration user type must be tenant or landlord' });
      }

      if (!flags.allow_registration) {
        return res.status(403).json({ message: 'Registration disabled' });
      }

      if (!isGlobalRegistrationEnabled(flags, registrationUserType)) {
        return res.status(403).json({
          message:
            registrationUserType === 'tenant'
              ? 'Tenant registration disabled'
              : 'Landlord registration disabled',
        });
      }

      try {
        const access = await evaluateRegistrationAccess({
          userType: registrationUserType,
          flags,
          stateId: body.state_id,
          lgaName: body.lga_name,
        });

        if (!access.allowed) {
          return res.status(403).json({
            message: access.message || 'Registration disabled for this location',
          });
        }
      } catch (error) {
        logger.error('Registration access evaluation error:', error);
        return res.status(500).json({ message: 'Failed to validate registration access' });
      }
    }

    if (!flags.allow_property_posting && req.path.includes('/properties') && req.method === 'POST') {
      return res.status(403).json({ message: 'Property posting disabled' });
    }

    if (!flags.allow_applications && req.path.includes('/applications') && req.method === 'POST') {
      return res.status(403).json({ message: 'Applications disabled' });
    }

    if (!flags.nin_number && req.path.includes('/nin') && req.method === 'POST') {
      return res.status(403).json({ message: 'NIN disabled' });
    }

    if (!flags.passport_number && req.path.includes('/passport') && req.method === 'POST') {
      return res.status(403).json({ message: 'Passport disabled' });
    }

    if (isDirectRegistrationRequest || isRegistrationPaymentInitRequest) {
      const body = req.body || {};
      const isForeigner =
        body.is_foreigner === true ||
        body.is_foreigner === 'true' ||
        body.is_foreigner === 1 ||
        body.is_foreigner === '1';
      const hasNIN = !!String(body.nin || '').trim();
      const hasPassport = !!String(body.international_passport_number || '').trim();

      if (!flags.nin_number && !isForeigner && hasNIN) {
        return res.status(403).json({ message: 'NIN disabled' });
      }

      if (!flags.passport_number && isForeigner && hasPassport) {
        return res.status(403).json({ message: 'Passport disabled' });
      }
    }

    next();
  } catch (error) {
    logger.error('Feature flag enforcement error:', error);
    res.status(500).json({ message: 'Failed to enforce feature flags' });
  }
};

module.exports = {
  DEFAULT_FEATURE_FLAGS,
  ensureFeatureFlagsTable,
  syncDefaultFeatureFlags,
  getFeatureFlagsMap,
  enforceFlags,
};
