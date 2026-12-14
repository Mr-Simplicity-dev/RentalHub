const logger = require('../utils/logger');
const db = require('./database');
const crypto = require('crypto');

const SENSITIVE_FIELDS = new Set([
  'password', 'currentpassword', 'newpassword', 'confirmpassword',
  'nin', 'bvn', 'nationalid', 'idnumber', 'passportnumber', 'internationalpassportnumber',
  'token', 'resettoken', 'otp', 'otpcode', 'secret', 'clientsecret', 'accesstoken', 'refreshtoken',
  'phoneverificationtoken', 'completiontoken', 'livecapturetoken',
  'passportdocumentimage', 'payloadencrypted', 'templateencrypted', 'embedding',
  'base64image', 'referencephoto', 'imageone', 'imagetwo', 'selfieimage', 'docimage',
  'image', 'images', 'photo', 'photos', 'selfie', 'avatar', 'profilephoto', 'passportphoto', 'documentimage',
  'documents', 'attachments', 'imageurl', 'photourl', 'documenturl', 'fileurl', 'attachmenturl',
  'cardnumber', 'cvv', 'cvc', 'expiry', 'expirydate', 'accountnumber', 'bankaccountnumber',
  'iban', 'routingnumber', 'sortcode', 'accountname',
  'email', 'contactemail', 'respondentemail', 'username',
  'phone', 'contactphone', 'phonenumber', 'mobile', 'mobilenumber', 'whatsapp',
  'respondentphone', 'agentphone', 'landlordphone', 'tenantphone',
  'alternatephone', 'alternateemail', 'secondaryphone', 'secondaryemail',
  'search', 'q', 'state', 'lga', 'lganame', 'city', 'town', 'street', 'address', 'fulladdress',
  'propertyaddress', 'postalcode', 'zip', 'zipcode', 'neighbourhood', 'neighborhood',
  'addressline', 'addressline1', 'addressline2', 'streetaddress', 'residentialaddress',
  'owneraddress', 'tenantaddress', 'officeaddress', 'businessaddress', 'homeaddress',
  'mailingaddress', 'postaladdress',
  'lat', 'lng', 'latitude', 'longitude', 'accuracy', 'altitude', 'heading', 'speed',
  'coordinates', 'coords', 'geo', 'gps', 'location', 'currentlocation', 'devicelocation',
  'pickuplocation', 'dropofflocation', 'destination', 'origin',
  'pickuplatitude', 'pickuplongitude', 'dropofflatitude', 'dropofflongitude',
  'gpslatitude', 'gpslongitude', 'propertylatitude', 'propertylongitude', 'locationlatitude', 'locationlongitude',
  'fullname', 'name', 'firstname', 'lastname', 'surname', 'othername',
  'middlename', 'maidenname', 'mothersmaidenname', 'nextofkin', 'nextofkinname', 'nextofkinphone', 'nextofkinaddress',
  'respondentname', 'agentname', 'landlordname', 'tenantname', 'ownername', 'customername', 'drivername',
  'dateofbirth', 'dob', 'birthdate', 'birthday', 'gender', 'answers', 'respondent', 'respondentdata',
  'confirmation', 'fingerprinttemplate', 'newphone', 'evidencenote', 'reviewnote', 'code', 'credentialsencrypted', 'devicefingerprint', 'pushtoken', 'fcmtoken', 'expopushtoken', 'apnstoken',
  'passportno', 'accountno', 'cardno', 'pin', 'transactionpin', 'recoverycode', 'recoverycodes',
  'securityanswer', 'passwordhash', 'secretkey', 'sessiontoken', 'apikey', 'privatekey', 'webhooksecret',
  'csrf', 'authorization', 'cookie',
]);
const normalizeAuditField = (key) => String(key).replace(/[^a-z0-9]/gi, '').toLowerCase();
const isPasswordAuditField = key => {
  const normalized = normalizeAuditField(key);
  return /password|passphrase|passwd/.test(normalized)
    || String(key).split(/[.[\]]+/).some(part => normalizeAuditField(part) === 'pwd');
};
const safeAuditRoute = url => String(url || '').split('?')[0]
  .replace(/(\/(?:verify-email|reset-password)\/)[^/]+/gi, '$1[REDACTED]');
const isCredentialRoute = route => /^\/(?:api\/)?(?:auth|assisted-registration)(?:\/|$)|^\/api\/users\/(?:commission-password|change-password|reset-password)(?:\/|$)|^\/api\/admin\/create-admin(?:\/|$)|^\/reset-password(?:\/|$)/i.test(route);
const SENSITIVE_FIELDS_NORMALIZED = new Set([...SENSITIVE_FIELDS].map(normalizeAuditField));
const isSensitiveAuditField = (key) => {
  const normalized = normalizeAuditField(key);
  if (isPasswordAuditField(key) || SENSITIVE_FIELDS_NORMALIZED.has(normalized)) return true;
  return String(key).split(/[.[\]]+/).some(part => {
    const segment = normalizeAuditField(part);
    return segment && SENSITIVE_FIELDS_NORMALIZED.has(segment);
  });
};
const sanitizeAuditBody = (body) => {
  if (Array.isArray(body)) return body.map(sanitizeAuditBody);
  if (!body || typeof body !== 'object') return body;
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [
    key,
    isSensitiveAuditField(key) ? '[REDACTED]' : (value && typeof value === 'object' ? sanitizeAuditBody(value) : value),
  ]));
};

const safeInt = (value) => {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const PUBLIC_READ_PATHS = new Set(['/api/health', '/api/properties/browse', '/api/properties/featured', '/api/properties/search']);
const isRoutinePublicRead = (req, res, action, targetType, env = process.env) => {
  return env.PUBLIC_READ_ACCESS_LOG_ENABLED === 'true' &&
    action === 'API Request' && targetType === 'system' &&
    ['GET', 'HEAD'].includes(req.method) && res.statusCode >= 200 && res.statusCode < 400 &&
    !req.user && !req.headers?.authorization && !req.headers?.cookie &&
    PUBLIC_READ_PATHS.has(String(req.originalUrl || '').split('?')[0].replace(/\/$/, ''));
};
const audit = (action, targetType) => {
  return (req, res, next) => {
    const start = Date.now();

    res.on('finish', async () => {
      try {
        if (isRoutinePublicRead(req, res, action, targetType)) {
          logger.info('Public read access', {
            method: req.method, route: String(req.originalUrl || '').split('?')[0],
            statusCode: res.statusCode, responseTimeMs: Date.now() - start,
          });
          return;
        }
        const actorId = safeInt(req.user ? req.user.id : null);

        // Get previous hash
        const lastLog = await db.query(
          `SELECT current_hash FROM audit_logs
           ORDER BY id DESC
           LIMIT 1`
        );

        const previousHash =
          lastLog.rows && lastLog.rows.length > 0
            ? lastLog.rows[0].current_hash
            : 'GENESIS';

        const timestamp = new Date().toISOString();

        const params = req.params || {};

        const targetId = safeInt(
          params.withdrawalId ||
          params.agentId ||
          params.disputeId ||
          params.propertyId ||
          params.reportId ||
          params.userId ||
          params.id ||
          null
        );

        const safeRoute = safeAuditRoute(req.originalUrl);
        const credentialRoute = isCredentialRoute(safeRoute);
        const actionText = action || `${req.method} ${safeRoute}`;

        // Create deterministic data string
        const dataString =
          (actorId || '') +
          actionText +
          (targetType || '') +
          (targetId || '') +
          timestamp +
          previousHash;

        // Generate SHA256 hash
        const currentHash = crypto
          .createHash('sha256')
          .update(dataString)
          .digest('hex');

        // Insert audit ledger entry
        await db.query(
          `INSERT INTO audit_logs
           (actor_id, action, target_type, target_id,
            ip_address, method, route, status_code,
            user_agent, metadata,
            previous_hash, current_hash)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            actorId,
            actionText,
            targetType || null,
            targetId,
            req.ip || null,
            req.method,
            safeRoute,
            res.statusCode,
            req.headers['user-agent'] || null,
            JSON.stringify({
              responseTimeMs: Date.now() - start,
              query: credentialRoute ? undefined : sanitizeAuditBody(req.query || {}),
              body: !credentialRoute && req.method !== 'GET' && req.body && typeof req.body === 'object'
                ? sanitizeAuditBody(req.body) : undefined
            }),
            previousHash,
            currentHash
          ]
        );
      } catch (err) {
        logger.error('Audit middleware error:', err.message);
      }
    });

    next();
  };
};

module.exports = audit;
module.exports.isRoutinePublicRead = isRoutinePublicRead;
module.exports.sanitizeAuditBody = sanitizeAuditBody;

module.exports.isPasswordAuditField = isPasswordAuditField;
module.exports.safeAuditRoute = safeAuditRoute;
module.exports.isCredentialRoute = isCredentialRoute;
