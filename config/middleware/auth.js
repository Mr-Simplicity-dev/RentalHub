const webSessions = require('../../services/webAuthSessions');
const logger = require('../utils/logger');
const jwt = require('jsonwebtoken');
const db = require('./database');
const { getAuthTokenFromRequest } = require('../utils/authCookies');
const { getSessionTokenIdentity } = require('../utils/sessionToken');
const { GENERAL_ADMIN_ROLES, normalizeRole } = require('../utils/roleHierarchy');
const { requirePrivilegedMfa } = require('../utils/twoFactor');

let userSuspensionSchemaReady = false;

const ensureUserSuspensionSchema = async () => {
  return Promise.resolve();
};

// Verify JWT Token
const authenticate = async (req, res, next) => {
  try {
    // Security: only reuse a user that an earlier middleware loaded from the
    // database. enforceFlags pre-attaches {id, user_type} straight from the
    // JWT; trusting that here would skip the token-version (logout-all),
    // deleted-account and suspension checks below.
    if (req.user?.id && !req.user._tokenOnly && (req.webSessionValidated || webSessions.nativeRequest(req))) {
      return await require('./assistedAccessGate')(req,res,next);
    }

    await ensureUserSuspensionSchema();

    const token = getAuthTokenFromRequest(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. No token provided.',
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const { userId, tokenVersion } = getSessionTokenIdentity(decoded);
    if (decoded.sid) {
      req.webSession = await webSessions.getService().validateAccess(decoded, webSessions.tabId(req),{ req });
      req.webSessionValidated = true;
    } else if (!webSessions.nativeRequest(req)) { throw webSessions.denied(); }

    const result = await db.query(
      `SELECT id, email, phone, phone_verified, user_type, identity_verified, subscription_active,
              assigned_state, assigned_city, assigned_lga, assigned_zone, full_name, is_recruitment_admin,
              preferred_state_id, preferred_lga_name, assisted_registration,
              deleted_at, is_active,
              account_suspended_reason,
              token_version
       FROM users
       WHERE id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid token. User not found.',
      });
    }

    const currentUser = result.rows[0];

    const dbVersion = Number(currentUser.token_version || 1);
    if (tokenVersion !== dbVersion) {
      return res.status(401).json({
        success: false,
        message: 'Session expired. Please log in again.',
      });
    }

    if (currentUser.deleted_at) {
      return res.status(403).json({
        success: false,
        message: 'Account deleted. Please contact support.',
      });
    }

    if (currentUser.is_active === false) {
      const reason = String(currentUser.account_suspended_reason || '').trim();
      return res.status(403).json({
        success: false,
        message: reason
          ? `Account suspended: ${reason}`
          : 'Account suspended. Please contact support.',
      });
    }

    req.auth = decoded;
    req.user = currentUser;
    return await require('./assistedAccessGate')(req,res,next);
  } catch (error) {
    logger.error('Auth error:', error);
    const invalidToken = error.code === 'AUTH_SESSION_INVALID' || ['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(error.name) ||
      ['Invalid session token payload', 'Token is not a session token', 'Invalid session token claims'].includes(error.message);
    return res.status(invalidToken ? 401 : 503).json({
      success: false,
      ...(invalidToken ? {} : { code: 'AUTH_CHECK_UNAVAILABLE' }),
      message: invalidToken ? 'Invalid or expired token.' : 'We could not check your sign-in. Please try again.',
    });
  }
};

const optionalAuthenticate = async (req, res, next) => {
  try {
    const token = getAuthTokenFromRequest(req);
    if (!token) {
      return next();
    }
    await ensureUserSuspensionSchema();

    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const { userId, tokenVersion } = getSessionTokenIdentity(decoded);
    if (decoded.sid) {
      req.webSession = await webSessions.getService().validateAccess(decoded, webSessions.tabId(req),{ req });
      req.webSessionValidated = true;
    } else if (!webSessions.nativeRequest(req)) { throw webSessions.denied(); }

    const result = await db.query(
      `SELECT id, email, phone, phone_verified, user_type, identity_verified, subscription_active,
              assigned_state, assigned_city, assigned_lga, assigned_zone, full_name, is_recruitment_admin,
              preferred_state_id, preferred_lga_name, assisted_registration,
              deleted_at, is_active,
              account_suspended_reason,
              token_version
       FROM users
       WHERE id = $1`,
      [userId]
    );

    const currentUser = result.rows[0];

    if (
      currentUser &&
      !currentUser.deleted_at &&
      currentUser.is_active !== false &&
      tokenVersion === Number(currentUser.token_version || 1)
    ) {
      req.auth = decoded;
      req.user = currentUser;
    }

    return next();
  } catch {
    return next();
  }
};

// Check if user is a landlord
const isLandlord = (req, res, next) => {
  if (req.user.user_type !== 'landlord') {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Landlords only.',
    });
  }
  next();
};

// Check if user is a tenant
const isTenant = (req, res, next) => {
  if (req.user.user_type !== 'tenant') {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Tenants only.',
    });
  }
  next();
};

// Check if user is verified
const isVerified = (req, res, next) => {
  if (!req.user.identity_verified) {
    return res.status(403).json({
      success: false,
      message: 'Please complete identity verification (NIN + Passport) first.',
    });
  }
  next();
};

// Check if tenant has active subscription
const hasActiveSubscription = (req, res, next) => {
  if (req.user.user_type === 'tenant' && !req.user.subscription_active) {
    return res.status(403).json({
      success: false,
      message: 'Please subscribe to access property details.',
    });
  }
  next();
};

// Check for super admin
const requireSuperAdmin = async (req, res, next) => {
  if (!req.user || req.user.user_type !== 'super_admin') {
    return res.status(403).json({ message: 'Super admin access only' });
  }
  await requirePrivilegedMfa(req, res, next);
};

// Check if user is admin OR super admin
const requireAdminOrSuperAdmin = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized',
    });
  }

  if (normalizeRole(req.user.user_type) === 'zonal_admin') {
    return res.status(403).json({ success: false, message: 'This endpoint is not yet zone-scoped' });
  }

  if (!GENERAL_ADMIN_ROLES.includes(normalizeRole(req.user.user_type))) {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Admin or Super Admin only.',
    });
  }

  await requirePrivilegedMfa(req, res, next);
};

const isLandlordOrAgent = (req, res, next) => {
  if (!['landlord', 'agent'].includes(req.user.user_type)) {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Landlords or assigned agents only.',
    });
  }
  next();
};

// Block sensitive, account-level actions while impersonating another account.
const requireNotImpersonating = (req, res, next) => {
  if (req.auth?.impersonation) {
    return res.status(403).json({
      success: false,
      message: 'This action is not allowed while impersonating another account.',
    });
  }
  next();
};

module.exports = {
  authenticate,
  optionalAuthenticate,
  isLandlord,
  isLandlordOrAgent,
  isTenant,
  isVerified,
  hasActiveSubscription,
  requireSuperAdmin,
  requireAdminOrSuperAdmin,
  requireNotImpersonating,
};
