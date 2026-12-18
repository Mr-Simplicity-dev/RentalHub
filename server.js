require('dotenv').config();
require('./config/utils/runtimePrivileges').dropRuntimePrivileges();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const { Server } = require('socket.io');

// ==================== STARTUP VALIDATION ====================
if (process.env.NODE_ENV === 'production') {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.includes('default')) {
    throw new Error('FATAL: JWT_SECRET must be set to a secure random string of at least 32 characters in production');
  }
  if (!process.env.NIN_ENCRYPTION_KEY || process.env.NIN_ENCRYPTION_KEY.length < 64) {
    throw new Error('FATAL: NIN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes AES-256) in production');
  }
} else {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'rentalhub_jwt_secret_at_least_32_characters_long_default';
  }
}
process.env.DB_HOST = process.env.DB_HOST || 'localhost';
process.env.DB_NAME = process.env.DB_NAME || 'rental_platform';
process.env.DB_USER = process.env.DB_USER || 'postgres';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'postgres';

// Security startup warnings
if (process.env.NODE_ENV === 'production') {
  if (!process.env.SMS_WEBHOOK_SECRET) {
    console.warn('WARNING: SMS_WEBHOOK_SECRET not set — SMS delivery webhook is blocked');
  }
  if ((!process.env.PREMBLY_SECRET_KEY && !process.env.PREMBLY_API_KEY) || process.env.PREMBLY_SECRET_KEY === 'your_secret_here') {
    console.warn('WARNING: PREMBLY_SECRET_KEY is not configured — NIN verification will fail');
  }
  if ((!process.env.PREMBLY_PUBLIC_KEY && !process.env.PREMBLY_APP_ID) || process.env.PREMBLY_PUBLIC_KEY === 'your_public_here') {
    console.warn('WARNING: PREMBLY_PUBLIC_KEY is not configured — NIN verification will fail');
  }
  if (!process.env.MONGODB_URI) {
    console.warn('WARNING: MONGODB_URI not set — blog generation and other cron jobs disabled');
  }
}

const db = require('./config/middleware/database');
const {
  getSessionTokenIdentity,
  hasTokenPurpose,
} = require('./config/utils/sessionToken');

const authRoutes = require('./routes/auth');
const propertyRoutes = require('./routes/properties');
const paymentRoutes = require('./routes/payments');
const applicationRoutes = require('./routes/applications');
const tenancyAgreementRoutes = require('./routes/tenancyAgreements');
const tenancyAgreementTemplateRoutes = require('./routes/tenancyAgreementTemplates');
const messageRoutes = require('./routes/messages');
const userRoutes = require('./routes/users');
const adminRoutes = require('./routes/admin');
const dashboardRoutes = require('./routes/dashboard');
const globalSearchRoutes = require('./routes/globalSearch');
const notificationRoutes = require('./routes/notifications');
const superAdminRoutes = require('./routes/superAdmin');
const transportationRoutes = require('./routes/transportation');
const transportationDriverRoutes = require('./routes/transportationDriver');
const transportationAdminRoutes = require('./routes/transportationAdmin');
const fumigationCleaningRoutes = require('./routes/fumigationCleaning');
const fumigationTeamRoutes = require('./routes/fumigationTeam');
const fumigationAdminRoutes = require('./routes/fumigationAdmin');
const serviceTrackingRoutes = require('./routes/serviceTracking');
const propertyUtilsRoutes = require('./routes/propertyUtils');
const propertyAlertsRoutes = require('./routes/propertyAlerts');
const adRoutes = require('./routes/ads');
const emailMarketingRoutes = require('./routes/emailMarketing');
const smsMarketingRoutes = require('./routes/smsMarketing');
const whatsappMarketingRoutes = require('./routes/whatsappMarketing');
const propertyTourMusicRoutes = require('./routes/propertyTourMusic');
const platformRatingRoutes = require('./routes/platformRatings');
const recruitmentRoutes = require('./routes/recruitment');
const referralRoutes = require('./routes/referrals');
const smsDeliveryRoutes = require('./routes/smsDelivery');
const appLinksRoutes = require('./routes/appLinks');
const downloadsRoutes = require('./routes/downloads');
const promoVideosRoutes = require('./routes/promoVideos');
const multilingualRoutes = require('./routes/multilingual');
const premblyRecoveryRoutes = require('./routes/premblyRecovery');
const whatsappWebhookRoutes = require('./routes/whatsappWebhook');

const disputesRoutes = require('./routes/disputes');
const disputeRoutes = require('./routes/disputeRoutes');
const legalRoutes = require('./routes/legal');
const complianceRoutes = require('./routes/compliance');
const exportRoutes = require('./routes/export');
const financialAdminRoutes = require('./routes/financialAdmin');
const stateAdminRoutes = require('./routes/stateAdmin');
const zonalAdminRoutes = require('./routes/zonalAdmin');
const zonalFinancialAdminRoutes = require('./routes/zonalFinancialAdmin');

const verificationRoutes = require('./routes/evidenceVerification.routes');
const agentCommissionRoutes = require('./routes/agentCommissions');
const adminAgentRoutes = require('./routes/adminAgents');
const listingAssistanceRoutes = require('./routes/listingAssistance');
const agentWithdrawalRoutes = require('./routes/agentWithdrawals');
const stateMigrationRoutes = require('./routes/stateMigrations');
const supportRoutes = require('./routes/support');
const systemRoutes = require('./routes/system');
const mobileDiagnosticsRoutes = require('./routes/mobileDiagnostics');

const damageReportRoutes = require('./routes/damageReports');
const diasporaAdminRoutes = require('./routes/diasporaAdmin');
const surveyRoutes = require('./routes/survey');
const adminSurveyRoutes = require('./routes/adminSurvey');
const rentSavingsRoutes = require('./routes/rentSavings');
const rentCalculatorRoutes = require('./routes/rentCalculator');
const adminInspectionRoutes = require('./routes/adminInspections');
const appealRoutes = require('./routes/appeals');
const voiceRoutes = require('./routes/voice');
const { startPaymentJobs, startPropertyJobs, startMarketingCommissionJobs } = require('./jobs/paymentJobs');
const { startRentSavingsJobs } = require('./jobs/rentSavingsJobs');
const { startSmsDeliveryJobs } = require('./jobs/smsDeliveryJobs');
const { startSmsMarketingJobs } = require('./jobs/smsMarketingJobs');
const { startWhatsappMarketingJobs } = require('./jobs/whatsappMarketingJobs');
const { startRecruitmentJobs } = require('./jobs/recruitmentJobs');
const { startPremblyRecoveryJobs } = require('./jobs/premblyRecoveryJobs');
const { startRegistrationReminderJobs } = require('./jobs/registrationReminderJobs');
const { startSupportReassignJobs } = require('./jobs/supportReassignJobs');
const { startPropertyTourJobs } = require('./jobs/propertyTourJobs');
const csrfProtection = require('./config/middleware/csrfProtection');
const securityAlertMiddleware = require('./config/middleware/securityAlertMiddleware');
const {
  authSensitiveLimiter,
  paymentOpsLimiter,
  verificationOpsLimiter,
  financeOpsLimiter,
  closeTranslationLimiter,
} = require('./config/middleware/securityRateLimiters');

const audit = require('./config/middleware/auditMiddleware');
const { enforceFlags } = require('./config/middleware/featureFlags');
const {
  getAllowedFrontendOrigins,
  getFrontendUrl,
} = require('./config/utils/frontendUrl');
const startScheduler = require('./config/utils/scheduler');
const locationRoutes = require('./routes/locationRoutes');
const { generateSitemap } = require('./config/utils/sitemapGenerator');
const blogRoutes = require('./routes/blogRoutes');
const cron = require('./services/backgroundJobRuntime').cron;
const mongoose = require('mongoose');

// Enable strict query mode to suppress Mongoose deprecation warning
mongoose.set('strictQuery', true);
mongoose.set('bufferCommands', false);

const connectMongoWithRetry = (retries = 6, delayMs = 5000) => {
  if (!process.env.MONGODB_URI || process.env.MONGODB_URI.includes('example.mongodb.net')) {
    console.warn('WARNING: MONGODB_URI not set or is placeholder — MongoDB-dependent features (blogs, cron) will not work');
    return;
  }

  mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log('MongoDB connected successfully'))
    .catch((err) => {
      if (retries <= 0) {
        console.error('MongoDB connection failed permanently — MongoDB-dependent features (blogs, cron) disabled:', err.message);
        return;
      }
      console.warn(`MongoDB connection failed (${retries} retries left, retrying in ${delayMs}ms): ${err.message}`);
      setTimeout(() => connectMongoWithRetry(retries - 1, Math.min(delayMs * 2, 60000)), delayMs);
    });
};

connectMongoWithRetry();

const Blog = require('./models/Blog');
const locations = require('./data/nigeriaLocations');
const slugify = require('./config/utils/slugify');
const { generateAIContent } = require('./config/utils/aiContentGenerator');
const configureRealtimeSocket = require('./config/utils/realtimeSocket');
const { setRealtimeIo } = require('./config/utils/realtimeEmitter');
const { generateTitles } = require('./config/utils/pageGenerator');
const { generateKeywords } = require('./config/utils/keywordGenerator');
const { generateBacklinks } = require('./config/utils/backlinkEngine');
const adminSeoRoutes = require('./routes/adminSeoRoutes');
const bankTransferRoutes = require('./routes/bankTransfers');
const adminBankTransfersRoutes = require('./routes/adminBankTransfers');
const virtualAccountRoutes = require('./routes/virtualAccounts');
const adminVirtualAccountRoutes = require('./routes/adminVirtualAccounts');
const virtualAccountWebhookRoutes = require('./routes/virtualAccountWebhook');
const {
  runEvidenceIntegrityMonitor,
} = require('./services/evidenceIntegrityMonitor.service');
const { runPayoutRetryCycle } = require('./services/payoutRetry.service');

const scheduleEvidenceIntegrityMonitoring = () => {
  const cronExpression =
    process.env.EVIDENCE_INTEGRITY_CRON?.trim() || '0 */6 * * *';
  const scanLimit = Math.max(
    Number(process.env.EVIDENCE_INTEGRITY_SCAN_LIMIT) || 200,
    1
  );

  const runMonitor = async () => {
    try {
      const summary = await runEvidenceIntegrityMonitor({ limit: scanLimit });
      if (summary.errors > 0) {
        logger.warn('Evidence integrity monitor finished with issues', { errors: summary.errors });
      } else {
        logger.info('Evidence integrity monitor completed', { disputes: summary.checked_disputes, verified: summary.verified });
      }
    } catch (err) {
      logger.error('Evidence integrity monitor failed', { error: err.message });
    }
  };

  runMonitor();
  cron.schedule(cronExpression, runMonitor);
  logger.info('Evidence integrity monitor scheduled', { cron: cronExpression });
};

const schedulePayoutRetries = () => {
  const payoutRetryEnabled = String(process.env.PAYOUT_RETRY_ENABLED || 'false').toLowerCase() === 'true';
  const cronExpression = process.env.PAYOUT_RETRY_CRON?.trim() || '*/10 * * * *';

  if (!payoutRetryEnabled) {
    logger.warn('Payout retry scheduler disabled by environment (PAYOUT_RETRY_ENABLED=false).');
    return;
  }

  const runRetries = async () => {
    try {
      const summary = await runPayoutRetryCycle();
      const totalErrors = (summary.agent?.errors || 0) + (summary.wallet?.errors || 0) + (summary.stateAdmin?.errors || 0);
      if (totalErrors > 0) {
        logger.warn('Payout retry cycle completed with issues', { errors: totalErrors });
      } else {
        logger.info('Payout retry cycle completed', {
          agent: summary.agent,
          wallet: summary.wallet,
          stateAdmin: summary.stateAdmin,
        });
      }
    } catch (err) {
      logger.error('Payout retry cycle failed', { error: err.message });
    }
  };

  runRetries();
  cron.schedule(cronExpression, runRetries);
  logger.info('Payout retry scheduler started', { cron: cronExpression });
};

let mongoCronJobsStarted = false;

// MongoDB connection monitoring
mongoose.connection.on('connected', () => {
  logger.info('MongoDB connected for cron jobs');
  startMongoCronJobs();
});

mongoose.connection.on('error', (err) => {
  logger.error('MongoDB connection error', { error: err.message });
});

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected — cron jobs paused');
});

const startMongoCronJobs = () => {
  if (!require('./services/backgroundJobRuntime').isLeader() || mongoCronJobsStarted) {
    return;
  }
  mongoCronJobsStarted = true;

  // AI blog generation (reduced from 20 to 3 per day for quality and cost)
  cron.schedule('0 1 * * *', async () => {
    if(mongoose.connection.readyState!==1)return {skipped:true,reason:'MONGODB_NOT_CONNECTED'};
    const DAILY_BUDGET_CENTS = Number(process.env.AI_BLOG_DAILY_BUDGET_CENTS) || 30;
    const MAX_POSTS_PER_DAY = Number(process.env.AI_BLOG_MAX_POSTS_PER_DAY) || 3;
    const postsPerDay = Math.min(MAX_POSTS_PER_DAY, Math.floor(DAILY_BUDGET_CENTS / 10));

    if (postsPerDay < 1) {
      logger.info('AI blog generation skipped: DAILY_BUDGET_CENTS too low');
      return;
    }

    try {
      logger.info('Generating AI blogs...');
      let created = 0;

      for (let i = 0; i < postsPerDay; i++) {
        let attempts = 0;
        let createdPost = false;

        while (!createdPost && attempts < 5) {
          attempts++;

          const state =
            locations[Math.floor(Math.random() * locations.length)];
          const lga =
            state.lgas[Math.floor(Math.random() * state.lgas.length)];

          const location = `${lga}, ${state.displayName}`;

          const titles = generateTitles(location);
          const keywordsList = generateKeywords(state.displayName, lga);
          const title = titles[Math.floor(Math.random() * titles.length)];
          const slug = slugify(title);

          const exists = await Blog.findOne({ slug });
          if (exists) {
            logger.info('Duplicate found, retrying...');
            continue;
          }

          const frontendUrl = getFrontendUrl();
          const content = `
# ${title}

Looking for houses for rent in ${location}? This detailed guide explains rental options, pricing, and tips.

## Types of Properties Available
- Self contain apartments
- 1 bedroom flats
- 2 bedroom apartments
- Duplex and family homes

## Cost of Renting in ${location}
Rental prices vary depending on:
- Property size
- Area demand
- Amenities available

## Why Choose ${location}?
- Affordable housing options
- Access to transport and markets
- Growing residential development

## Tips for Renting
- Inspect property before payment
- Compare prices across listings
- Verify landlord details

## Explore More
- Houses for rent in ${location}
- Cheap apartments in ${location}
- Flats available in ${location}

Visit: ${frontendUrl}/nigeria/${slugify(`${state.displayName}`)}

Start your search today and find the best home in ${location}.
`;

          const fullContent = `${generateAIContent(location)}\n\n${generateBacklinks(
            state.displayName,
            lga
          )}\n\n${content}`;

          await Blog.create({
            status: "draft",
            title,
            slug,
            content: fullContent,
            keywords: keywordsList,
          });

          created++;
          createdPost = true;

          logger.info('Created:', title);
        }
      }

      logger.info(`Total blogs created today: ${created}`);
    } catch (err) {
      logger.error('AI blog error:', err.message);
    }
  });

  // Homepage discovery uses the sitemap; the Indexing API is for eligible job/live-stream pages.
  cron.schedule('0 2 * * *', async () => {
    const response=await require('./config/utils/ssrfGuard').get(`${getFrontendUrl()}/sitemap.xml`,{timeout:15000,responseType:'text',maxContentLength:5*1024*1024});
    if(!/<(?:sitemapindex|urlset)(?:\s|>)/i.test(String(response.data)))throw Object.assign(new Error('Sitemap XML is unavailable'),{code:'SITEMAP_XML_INVALID'});
    logger.info('Daily sitemap availability check completed');
  });
};

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const clientBuildPath = path.join(__dirname, 'client', 'build');
const clientIndexPath = path.join(clientBuildPath, 'index.html');
const hasClientBuild = fs.existsSync(clientIndexPath);
const apiRateLimitWindowMs =
  Number(process.env.API_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;
const apiRateLimitMax =
  Number(process.env.API_RATE_LIMIT_MAX) || (isProduction ? 2000 : 10000);
const authRateLimitWindowMs =
  Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;
const authRateLimitMax =
  Number(process.env.AUTH_RATE_LIMIT_MAX) || (isProduction ? 30 : 200);
const allowedOrigins = new Set(getAllowedFrontendOrigins());

const TRUST_PROXY_COUNT = Number(process.env.TRUST_PROXY_COUNT);
// Default 1 because nginx is the only proxy proven by repository evidence.
// Cloudflare may add another hop, but the exact runtime value is not proven
// here. Before deployment, read each live worker's TRUST_PROXY_COUNT from its
// /proc/<pid>/environ and confirm the chain; do not trust client-supplied
// forwarding headers by raising this value speculatively.
app.set('trust proxy', Number.isFinite(TRUST_PROXY_COUNT) ? TRUST_PROXY_COUNT : 1);

// CSP nonce — generated per-request for inline scripts (production React SPA served by Express)
app.use((req, res, next) => {
  res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
  next();
});

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: [
        "'self'",
        (req, res) => `'nonce-${res.locals.cspNonce}'`,
        "cdn.jsdelivr.net",
        "js-eu1.hs-scripts.com",
        "js.hs-scripts.com",
        "www.googletagmanager.com",
        "https://challenges.cloudflare.com",
        "https://static.cloudflareinsights.com",
        "https://accounts.google.com",
        "https://maps.googleapis.com",
        "https://eventgw.twilio.com",
        "https://*.twilio.com",
        "wss://*.twilio.com",
      ],
      imgSrc: [
        "'self'",
        "res.cloudinary.com",
        "data:",
        "blob:",
        "js-eu1.hs-scripts.com",
        "www.googletagmanager.com",
        "https://challenges.cloudflare.com",
        "https://static.cloudflareinsights.com",
        "https://lh3.googleusercontent.com",
        "https://*.googleusercontent.com",
        "https://maps.gstatic.com",
        "https://maps.googleapis.com",
      ],
      connectSrc: [
        "'self'",
        "ws://*.rentalhub.com.ng",
        "wss://*.rentalhub.com.ng",
        "ws://rentalhub.com.ng",
        "wss://rentalhub.com.ng",
        "ws://localhost:*",
        "wss://localhost:*",
        "https://127.0.0.1:*",
        "wss://127.0.0.1:*",
        "api.paystack.co",
        "api.hubspot.com",
        "forms.hubspot.com",
        "www.google-analytics.com",
        "www.googletagmanager.com",
        "https://challenges.cloudflare.com",
        "https://accounts.google.com",
        "https://maps.googleapis.com",
        "https://eventgw.twilio.com",
        "https://*.twilio.com",
        "wss://*.twilio.com",
      ],
      fontSrc: ["'self'", "fonts.googleapis.com", "fonts.gstatic.com", "data:"],
      styleSrc: ["'self'", "'unsafe-inline'", "fonts.googleapis.com", "https://challenges.cloudflare.com", "https://accounts.google.com"],
      mediaSrc: ["'self'", "res.cloudinary.com", "api.cloudinary.com", "blob:"],
      frameSrc: ["'self'", "app.hubspot.com", "https://challenges.cloudflare.com", "https://accounts.google.com"],
      frameAncestors: ["'self'"],
    },
  },
  frameguard: { action: 'sameorigin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  permissionsPolicy: {
    features: {
      camera: ["'none'"],
      microphone: ["'none'"],
      geolocation: ["'none'"],
      fullscreen: ["'self'"],
      payment: ["'self'"],
    },
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  },
}));

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin.replace(/\/+$/, ''))) {
        return callback(null, true);
      }

      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);

app.use((err, req, res, next) => {
  if (err && err.message === 'Not allowed by CORS') {
    return res.status(403).json({
      success: false,
      message: 'CORS request rejected: origin not permitted',
    });
  }
  next(err);
});

app.use(require('./config/middleware/seoRobots'));
app.use('/', require('./routes/publicPropertySeoRoutes'));
app.use('/', locationRoutes);
app.use('/', blogRoutes);
app.use('/.well-known', appLinksRoutes);

// Google Search Console / Site Verification file handler
app.get('/google:code.html', (req, res) => {
  const code = req.params.code;
  if (/^[a-zA-Z0-9_-]+$/.test(code)) {
    return res.type('text/html').send(`google-site-verification: google${code}.html`);
  }
  return res.status(404).send('Not found');
});

// Uploaded files are served through authenticated routes only — never via public static
const authenticatedUploadsStaticOptions = {
  dotfiles: 'deny',
  index: false,
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-RentalHub-Access', 'authenticated-route-required');
  },
};

// Ad-space uploads are served publicly since ad content is inherently public.
// Passport uploads remain authenticated-only via routes/users.js.
const staffPhotosUploadPath = path.join(__dirname, 'uploads', 'staff-photos');
app.use('/uploads/staff-photos', (req, res, next) => {
  const ext = path.extname(req.path || '').toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    return res.status(404).end();
  }
  return next();
}, express.static(staffPhotosUploadPath, {
  dotfiles: 'deny',
  index: false,
  maxAge: '1d',
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  },
}));

const adSpacesUploadPath = path.join(__dirname, 'uploads', 'ad-spaces');
if (fs.existsSync(adSpacesUploadPath)) {
  app.use('/uploads/ad-spaces', express.static(adSpacesUploadPath, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1d',
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ext = path.extname(filePath).toLowerCase();
      const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
      if (!ALLOWED_IMAGE_EXTS.has(ext)) {
        res.setHeader('Content-Type', 'application/octet-stream');
      }
    },
  }));
}

const limiter = rateLimit({
  windowMs: apiRateLimitWindowMs,
  max: apiRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please wait a moment and try again.',
  },
  skip: (req) => req.path === '/health',
});

const authLimiter = rateLimit({
  windowMs: authRateLimitWindowMs,
  max: authRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication requests. Please wait a moment and try again.',
  },
  skip: (req) => req.method === 'GET',
});

app.use('/api/', limiter);

// Request timeout — prevents hung connections from exhausting resources
const requestTimeout = (timeoutMs) => (req, res, next) => {
  const propertyMediaUpload = (req.method === 'POST' && /^\/api\/properties(?:\/\d+\/(?:photos|clips)|\/live-capture\/photo)?\/?$/i.test(req.path)) || (req.method === 'PUT' && /^\/api\/properties\/draft\/media\/[A-Za-z0-9._:-]{16,80}\/?$/i.test(req.path));
  const propertyAssessment = req.method === 'POST' && /^\/api\/properties\/(?:damage-analysis|\d+\/damage-report)\/?$/i.test(req.path);
  const deadline = propertyMediaUpload ? Math.max(timeoutMs, 240000) : propertyAssessment ? Math.max(timeoutMs, 90000) : timeoutMs;
  const timer = setTimeout(() => {
    if (!res.headersSent) {
      res.status(408).json({ success: false, message: propertyMediaUpload ? 'The upload took too long. Your listing may already be saved. Retry using the same form to avoid a duplicate.' : propertyAssessment ? 'The photo assessment took too long. You can retry the analysis or complete the report manually.' : 'Request timeout' });
    }
  }, deadline);
  res.once('finish', () => clearTimeout(timer));
  res.once('close', () => clearTimeout(timer));
  next();
};

app.use(requestTimeout(Number(process.env.REQUEST_TIMEOUT_MS) || 30000));

app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Twilio voice webhooks arrive as form-encoded POSTs (parsed above) and do NOT
// send browser CSRF tokens, so the voice router is mounted here — after the
// body parsers and before the global CSRF/sanitizer chain.
app.use('/voice', voiceRoutes);

// Meta's WhatsApp webhook verification handshake sends hub.mode / hub.verify_token /
// hub.challenge — the input sanitizer below deletes query keys containing dots,
// so like /voice this route must be mounted before the sanitizer chain.
app.use('/api/whatsapp/webhook', whatsappWebhookRoutes);

// Payment provider callbacks: no browser session and no CSRF token, and the
// body has to reach the signature check byte-for-byte (req.rawBody).
app.use('/api/virtual-accounts/webhook', virtualAccountWebhookRoutes);

const hpp = require('hpp');
app.use(hpp({
  whitelist: [
    'page', 'limit', 'offset', 'sort', 'order',
    'status', 'type', 'category', 'role',
    'search', 'q', 'keyword',
    'min_price', 'max_price', 'min_rent', 'max_rent',
    'state_id', 'lga', 'city', 'bedrooms',
    'start_date', 'end_date', 'from', 'to',
    'days', 'filter',
  ],
}));
const inputSanitizer = require('./config/middleware/inputSanitizer');
app.use(inputSanitizer);
app.use(securityAlertMiddleware);
app.use(csrfProtection);

// Add correlation ID for request tracing
const { v4: uuidv4 } = require('uuid');
const logger = require('./config/utils/logger');
const { buildHealthCheckPayload } = require('./config/utils/healthCheck');
app.use((req, res, next) => {
  req.correlationId = req.headers['x-correlation-id'] || uuidv4();
  res.setHeader('x-correlation-id', req.correlationId);
  req.logger = logger.child({ correlationId: req.correlationId });
  next();
});

app.use(audit('API Request', 'system'));

app.get('/', (req, res) => {
  if (fs.existsSync(clientIndexPath)) {
    if (!res.locals.cspNonce) return res.sendFile(clientIndexPath);
    const html = fs.readFileSync(clientIndexPath, 'utf8');
    const patched = html.replace(/<script\s/g, `<script nonce="${res.locals.cspNonce}" `);
    return res.type('html').send(patched);
  }

  res.json({
    status: 'ok',
    message: 'Amana RentalHub NG API is running',
  });
});

app.get('/api/health', async (req, res) => {
  let healthStatus = 'OK';

  try {
    await db.query('SELECT 1');
  } catch {
    healthStatus = 'DEGRADED';
  }

  if (healthStatus === 'OK' && process.env.SHARED_REDIS_ENABLED === 'true') {
    try {
      const redis = require('./config/utils/redis');
      if (redis && typeof redis.ping === 'function') {
        await redis.ping();
      }
    } catch {
      healthStatus = 'DEGRADED';
    }
  }

  if (healthStatus === 'OK' && process.env.NODE_ENV === 'test' &&
      process.env.CAPACITY_TEST_MODE === 'true' && process.env.BACKGROUND_JOBS_ENABLED === 'false' &&
      !db.isMockActive()) {
    try {
      const result = await db.query('SELECT current_database() AS name');
      if (String(result.rows[0]?.name || '').endsWith('_capacity_test')) res.set('X-RentalHub-Isolated-Capacity', 'true');
    } catch {}
  }
  const statusCode = healthStatus === 'OK' ? 200 : 503;
  res.status(statusCode).json(buildHealthCheckPayload({ status: healthStatus }));
});

app.get(['/sitemap.xml','/sitemap-:part(\\d+).xml'], async (req, res) => {
  try {
    const sitemap = await generateSitemap({part:req.params.part});
    res.header('Content-Type', 'application/xml');
    res.send(sitemap);
  } catch (err) {
    res.status(err.status===404?404:503).send(err.status===404?'Sitemap part not found':'Sitemap is temporarily unavailable');
  }
});

const publicDownloadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProduction ? 100 : 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many download requests. Please try again later.' },
});

// Mobile release downloads must stay public and available even when database-backed
// feature flag checks are unavailable.
app.use('/api/downloads', publicDownloadLimiter, downloadsRoutes);
app.use('/api/promo-videos', promoVideosRoutes);
app.use('/api/multilingual', multilingualRoutes);
app.get('/api/downloads/app-version', publicDownloadLimiter, (req, res, next) => {
  req.url = '/app-version';
  return downloadsRoutes(req, res, next);
});
app.post('/api/downloads/app-version', publicDownloadLimiter, (req, res, next) => {
  req.url = '/app-version';
  req.method = 'GET';
  return downloadsRoutes(req, res, next);
});
app.get('/api/downloads/latest-version', publicDownloadLimiter, (req, res, next) => {
  req.url = '/latest-version';
  return downloadsRoutes(req, res, next);
});
app.post('/api/downloads/latest-version', publicDownloadLimiter, (req, res, next) => {
  req.url = '/latest-version';
  req.method = 'GET';
  return downloadsRoutes(req, res, next);
});
app.get('/downloads/app-version', publicDownloadLimiter, (req, res, next) => {
  req.url = '/app-version';
  return downloadsRoutes(req, res, next);
});
app.use('/api/sms', smsDeliveryRoutes);
app.use('/api/prembly', premblyRecoveryRoutes);
app.use('/api', enforceFlags);

app.get('/api/auth/verify-email', async (req, res) => {
  const { token } = req.query;

  if (!token) {
    return res.status(400).json({
      success: false,
      message: 'Token missing',
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!hasTokenPurpose(decoded, 'email-verification')) {
      throw new Error('Invalid email verification token purpose');
    }

    const result = await db.query(
      `UPDATE users
       SET email_verified = TRUE,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, email_verified`,
      [decoded.userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    res.json({
      success: true,
      message: 'Email verified successfully',
    });
  } catch (err) {
    logger.error('Verify email error:', err);

    res.status(400).json({
      success: false,
      message: 'Invalid or expired token',
    });
  }
});

// Build standard per-route limiter
const buildRouteLimiter = (max, windowMinutes = 15) => {
  const charged = Symbol('routeLimitCharged');
  const limit = rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${req.baseUrl.toLowerCase()}:${req.ip}`,
  message: { success: false, message: 'Too many requests for this service. Please slow down.' },
  });
  return (req, res, next) => {
    if (req[charged]) return next();
    req[charged] = true;
    return limit(req, res, next);
  };
};

// Routers mounted at /api must only charge requests they actually serve.
const limitMatchingPaths = (pattern, limiter) => (req, res, next) =>
  pattern.test(req.path) ? limiter(req, res, next) : next();

const adminLimiter = buildRouteLimiter(isProduction ? 200 : 500);
const generalOpsLimiter = buildRouteLimiter(isProduction ? 500 : 2000);
const propertyOpsLimiter = buildRouteLimiter(isProduction ? 300 : 1000);

app.use('/api/auth', authLimiter, authSensitiveLimiter, authRoutes);
app.use('/api/assisted-registration', require('./routes/assistedRegistration'));
app.use('/api/properties', propertyOpsLimiter, propertyRoutes);
app.use('/api/payments', paymentOpsLimiter, paymentRoutes);
app.use('/api/bank-transfer', generalOpsLimiter, bankTransferRoutes);
app.use('/api/virtual-accounts', generalOpsLimiter, virtualAccountRoutes);
app.use('/api/applications', generalOpsLimiter, applicationRoutes);
app.use('/api/tenancy-agreements', generalOpsLimiter, tenancyAgreementRoutes);
app.use('/api/tenancy-agreement-templates', adminLimiter, tenancyAgreementTemplateRoutes);
app.use('/api/messages', generalOpsLimiter, messageRoutes);
app.use('/api/calls', generalOpsLimiter, require('./routes/callDirectory'));
app.use('/api/users', generalOpsLimiter, userRoutes);
// Google's redirect carries OAuth state, not a Amana RentalHub tab session token.
// SEO routes enforce their own Super Admin authorization except the state-bound callback.
app.use('/api/admin/seo', adminLimiter, adminSeoRoutes);
app.use('/api/admin', adminLimiter, adminRoutes);
app.use('/api/admin/diaspora', adminLimiter, diasporaAdminRoutes);
app.use('/api/survey', generalOpsLimiter, surveyRoutes);
app.use('/api/admin/survey', adminLimiter, adminSurveyRoutes);
app.use('/api/admin/bank-transfers', adminLimiter, adminBankTransfersRoutes);
app.use('/api/admin/virtual-accounts', adminLimiter, adminVirtualAccountRoutes);
app.use('/api/dashboard', generalOpsLimiter, dashboardRoutes);
app.use('/api/search', generalOpsLimiter, globalSearchRoutes);
app.use('/api/notifications', generalOpsLimiter, notificationRoutes);
app.use('/api/super', adminLimiter, superAdminRoutes);
app.use('/api/transportation/driver', generalOpsLimiter, transportationDriverRoutes);
app.use('/api/transportation', generalOpsLimiter, transportationRoutes);
app.use('/api/transportation-admin', adminLimiter, transportationAdminRoutes);
app.use('/api/fumigation/team', generalOpsLimiter, fumigationTeamRoutes);
app.use('/api/fumigation-cleaning', generalOpsLimiter, fumigationCleaningRoutes);
app.use('/api/fumigation-admin', adminLimiter, fumigationAdminRoutes);
app.use('/api/service-tracking', generalOpsLimiter, serviceTrackingRoutes);
app.use('/api/property-utils', generalOpsLimiter, propertyUtilsRoutes);
app.use('/api/property-alerts', generalOpsLimiter, propertyAlertsRoutes);
app.use('/api/ads', generalOpsLimiter, adRoutes);
app.use('/api/email-marketing', generalOpsLimiter, emailMarketingRoutes);
app.use('/api/sms-marketing', generalOpsLimiter, smsMarketingRoutes);
app.use('/api/whatsapp-marketing', generalOpsLimiter, whatsappMarketingRoutes);
app.use('/api/super/property-tour-music', adminLimiter, propertyTourMusicRoutes);
app.use('/api/platform-ratings', generalOpsLimiter, platformRatingRoutes);
app.use('/api/recruitment', generalOpsLimiter, recruitmentRoutes);
app.use('/api/referrals', generalOpsLimiter, referralRoutes);
app.use('/api', limitMatchingPaths(/^\/rent-stats\/?$/i, generalOpsLimiter), require('./routes/rentStats'));

app.use('/api/disputes', generalOpsLimiter, disputesRoutes);
app.use('/api/disputes', generalOpsLimiter, disputeRoutes);
app.use('/api/legal', generalOpsLimiter, legalRoutes);
app.use('/api/compliance', generalOpsLimiter, complianceRoutes);
app.use('/api/export', generalOpsLimiter, exportRoutes);
app.use('/api/financial-admin', financeOpsLimiter, financialAdminRoutes);
app.use('/api/state-admin', adminLimiter, stateAdminRoutes);
app.use('/api/zonal-admin', adminLimiter, zonalAdminRoutes);
app.use('/api/zonal-financial-admin', adminLimiter, zonalFinancialAdminRoutes);

app.use('/api/evidence', verificationOpsLimiter, verificationRoutes);
app.use('/api/staff-verification', require('./routes/staffVerification'));
app.use('/api/commissions', financeOpsLimiter, agentCommissionRoutes);
app.use('/api/admin/agents', adminLimiter, adminAgentRoutes);
app.use('/api/listing-assistance', generalOpsLimiter, listingAssistanceRoutes);
app.use('/api/withdrawals', financeOpsLimiter, agentWithdrawalRoutes);
app.use('/api/state-migrations', generalOpsLimiter, stateMigrationRoutes);
app.use('/api/admin-conduct', adminLimiter, require('./routes/adminConduct'));
app.use('/api/support-languages', adminLimiter, require('./routes/supportLanguages'));
app.get('/api/support-channels',(_req,res)=>{const phone=require('./config/utils/whatsappPolicy').normalizeWhatsAppPhone(process.env.WHATSAPP_SUPPORT_PHONE);res.json({success:true,data:{whatsapp_url:phone?'https://wa.me/'+phone:null,whatsapp_ready:Boolean(phone&&process.env.WHATSAPP_PHONE_NUMBER_ID&&process.env.WHATSAPP_META_TOKEN)}});});
app.use('/api/property-protection', adminLimiter, require('./routes/propertyProtection'));
const whatsappCallQueueLimiter = buildRouteLimiter(isProduction ? 3000 : 6000);
app.use('/api/whatsapp-support',
  limitMatchingPaths(/^\/calls(?:\/|$)/, whatsappCallQueueLimiter),
  limitMatchingPaths(/^(?!\/calls(?:\/|$))/, adminLimiter),
  require('./routes/whatsappSupport'));
app.use('/api/support', adminLimiter, supportRoutes);
app.use('/api/system', adminLimiter, systemRoutes);
app.post('/api/mobile/diagnostics/crash', require('./config/middleware/auth').optionalAuthenticate, require('./config/middleware/securityRateLimiters').mobileTelemetryLimiter);
app.post('/api/mobile/analytics/events', require('./config/middleware/auth').optionalAuthenticate, require('./config/middleware/securityRateLimiters').mobileTelemetryLimiter);
app.use('/api/mobile', generalOpsLimiter, mobileDiagnosticsRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/damage-reports', generalOpsLimiter, damageReportRoutes);
app.use('/api/rent-savings', generalOpsLimiter, rentSavingsRoutes);
app.use('/api/rent-calculator', generalOpsLimiter, rentCalculatorRoutes);
app.use('/api/admin/inspections', adminLimiter, adminInspectionRoutes);
app.use('/api', limitMatchingPaths(/^\/(?:admin\/)?appeals(?:\/|$)/i, generalOpsLimiter), appealRoutes);
app.use('/api', limitMatchingPaths(/^\/(?:nigeria|areas)(?:\/|$)/i, generalOpsLimiter), locationRoutes);

const tourMusicPresetsPath = path.join(__dirname, 'Video-Presets_290_Royalty_Free_Background_Music_Tracks');
if (fs.existsSync(tourMusicPresetsPath)) {
  app.use('/Video-Presets_290_Royalty_Free_Background_Music_Tracks', express.static(tourMusicPresetsPath, {
    dotfiles: 'deny',
    index: false,
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.mp3') res.setHeader('Content-Type', 'audio/mpeg');
      else if (ext === '.wav') res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Accept-Ranges', 'bytes');
    },
  }));
}

app.use(express.static(clientBuildPath));

app.get(/^\/(?!api\/|socket\.io\/|uploads\/|Video-Presets_290_Royalty_Free_Background_Music_Tracks\/).*/, (req, res, next) => {
  if (!fs.existsSync(clientIndexPath)) return next();
  if (!res.locals.cspNonce) return res.sendFile(clientIndexPath);
  const html = fs.readFileSync(clientIndexPath, 'utf8');
  const patched = html.replace(/<script\s/g, `<script nonce="${res.locals.cspNonce}" `);
  res.type('html').send(patched);
});

app.use((err, req, res, next) => {
  if (err && (err.name === 'MongooseError' || err.name === 'MongoNetworkError' || err.message?.includes('buffering timed out'))) {
    console.warn('[AI Studio] Database offline — returning mock empty response');
    if (req.method === 'GET') {
      return res.json(req.path.endsWith('s') || req.path.endsWith('s/') ? [] : {});
    }
    return res.status(503).json({ error: 'Service temporarily unavailable (database offline)' });
  }
  next(err);
});

app.use((err, req, res, next) => {
  const statusCode = err.status || err.statusCode || 500;
  const isServerError = statusCode >= 500;

  const log = req.logger || logger;
  if (isProduction && isServerError) {
    log.error('UNHANDLED ERROR', { correlationId: req.correlationId, error: err.message, stack: err.stack });
  } else {
    log.error('Route error', { correlationId: req.correlationId, statusCode, error: err.message });
  }

  const safeMessage = isProduction && isServerError
    ? 'Internal Server Error'
    : err.message || 'Internal Server Error';

  const response = {
    success: false,
    message: safeMessage,
  };

  // In development, include correlation ID for debugging
  if (!isProduction && req.correlationId) {
    response.correlationId = req.correlationId;
  }

  // Do NOT include stack traces in responses even in development
  res.status(statusCode).json(response);
});

const PORT = Number(process.env.APP_PORT || process.env.PORT || 3000);
let backgroundServicesStarted = false;

// const ensureStartupSchema = async () => {
//   try {
//     await db.query(`
//       ALTER TABLE users
//         ALTER COLUMN user_type TYPE VARCHAR(50);
//     `);
//   } catch (err) {
//     // Ignore if already the right type
//     if (!err.message?.includes('already')) {
//       logger.error('ensureStartupSchema warning:', err.message);
//     }
//   }
// };

const ensureStartupSchema = async () => {
  // Startup schema changes are disabled.
  // Schema is now handled by migrations.
  return;
};

// The survey LGA boundary data (geo/nigeria_lgas.json) is intentionally NOT
// committed to git (third-party GADM geometry — see .gitignore). To guarantee
// it is always present, regenerate it in the background at startup if missing.
const ensureSurveyBoundaryData = () => {
  const boundaryPath = path.join(__dirname, 'geo', 'nigeria_lgas.json');
  if (fs.existsSync(boundaryPath)) {
    return;
  }

  logger.warn('Survey boundary data missing (geo/nigeria_lgas.json). Regenerating in the background...');

  try {
    const { spawn } = require('child_process');
    const scriptPath = path.join(__dirname, 'scripts', 'fetchNigeriaLgaBoundaries.js');
    const child = spawn(process.execPath, [scriptPath], { detached: true, stdio: 'ignore' });
    child.on('error', (error) => {
      logger.error('Survey boundary regeneration failed:', error.message);
    });
    child.unref();
  } catch (error) {
    logger.error('Could not start survey boundary regeneration:', error.message);
  }
};

const startBackgroundServices = () => {
  if (backgroundServicesStarted) {
    return;
  }

  backgroundServicesStarted = true;
  startMongoCronJobs();
  require('./jobs/seoJobs').startSeoJobs();
  ensureSurveyBoundaryData();
startPaymentJobs();
startPropertyJobs();
  require('./services/backgroundJobRuntime').cron.schedule('*/5 * * * *', () => require('./services/propertyCaptureTicketService').cleanupExpiredStagedPhotos(), { name: 'property-staged-photo-cleanup' });
startMarketingCommissionJobs();
  startRentSavingsJobs();
  startSmsDeliveryJobs();
  require('./services/backgroundJobRuntime').cron.schedule('*/10 * * * *',
    () => require('./services/officePhoneRecovery').cleanExpired(), { name: 'office-phone-recovery-expiry' });
  startSmsMarketingJobs();
  startWhatsappMarketingJobs();
  require('./jobs/propertyAlertDeliveryJobs').startPropertyAlertDeliveryJobs();
  startRecruitmentJobs();
  startPremblyRecoveryJobs();
  startRegistrationReminderJobs();
  startSupportReassignJobs();
  require('./jobs/propertyProtectionJobs').startPropertyProtectionJobs();
  require('./services/conductPaymentService').startConductReconciliation();
  startPropertyTourJobs();
  require('./services/backgroundJobRuntime').interval(()=>require('./services/callCapacityService').prune(),3600000);
  require('./jobs/auditLogRetentionJobs').startAuditLogRetentionJobs();
  startScheduler();
  scheduleEvidenceIntegrityMonitoring();
  schedulePayoutRetries();
};

const handleServerStartupError = (err) => {
  if (err.code === 'EADDRINUSE') {
    logger.error(
      `Port ${PORT} is already in use. Another instance of this server may already be running. Stop the existing process or set APP_PORT to a free port before restarting.`
    );
  } else {
    logger.error('Server startup failed:', err);
  }

  process.exit(1);
};

const server = http.createServer(app);

server.once('error', handleServerStartupError);

const startServer = () => {
  server.listen(PORT, process.env.APP_HOST || '0.0.0.0', () => {
    logger.info(`Server running on port ${PORT}`);
    if (process.send) process.send('ready');
  });
};

ensureStartupSchema().then(() => {
  startServer();
  if (process.env.BACKGROUND_JOBS_ENABLED !== 'false') require('./services/backgroundJobRuntime').start(startBackgroundServices);
}).catch((err) => {
  logger.error('Startup schema migration failed:', err.message);
  startServer();
  if (process.env.BACKGROUND_JOBS_ENABLED !== 'false') require('./services/backgroundJobRuntime').start(startBackgroundServices);
});

// Graceful shutdown — drain connections, stop jobs, close DB
const gracefulShutdown = async (signal) => {
  logger.info(`\n${signal} received. Starting graceful shutdown...`);

  server.close(() => {
    logger.info('HTTP server closed. No longer accepting connections.');
  });

  // Force close remaining sockets after 10s
  const forceExit = setTimeout(() => {
    logger.error('Forced exit after shutdown timeout.');
    process.exit(1);
  }, 10000);

  try {
    const jobsDrained=await require('./services/backgroundJobRuntime').stop();
    if(!jobsDrained){require('./config/utils/propertyTourVideo').stopActiveTourEncoders();process.exit(0);}
    await require('./services/callStateBridge').getBridge().stop();
    await new Promise(resolve=>io.close(resolve));
    await closeTranslationLimiter().catch((err) => logger.error('Translation limiter close error:', err.message));
    // Close DB pool
    await require('./config/utils/redis').quit().catch(() => {});
    await db.end().catch((err) => logger.error('DB pool close error:', err.message));
    logger.info('Database pool closed.');

    // Close MongoDB connection
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
      logger.info('MongoDB connection closed.');
    }

    clearTimeout(forceExit);
    logger.info('Graceful shutdown completed.');
    process.exit(0);
  } catch (err) {
    logger.error('Shutdown error:', err.message);
    clearTimeout(forceExit);
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection:', reason instanceof Error ? reason.message : reason);
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error.message);
  process.exit(1);
});

const io = new Server(server, {
  cors: {
    origin: Array.from(allowedOrigins),
    credentials: true,
  },
});

if(process.env.NODE_ENV==='production')io.adapter(require('@socket.io/postgres-adapter').createAdapter(db,{channelPrefix:'rentalhub.socket'}));

// Socket.io authentication middleware
io.use(async (socket, next) => {
  try {
    const token = require('./config/utils/authCookies').getSocketAuthToken(socket);

    if (!token) {
      return next(new Error('Authentication required'));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const { userId, userType, tokenVersion } = getSessionTokenIdentity(decoded);
    await require('./services/webSessionSockets').authorize(socket,decoded);

    const userResult = await db.query(
      `SELECT id, user_type, is_active, deleted_at, token_version, assisted_registration
       FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );

    if (!userResult.rows.length || userResult.rows[0].deleted_at || userResult.rows[0].is_active === false) {
      return next(new Error('User account is not active'));
    }

    const userData = userResult.rows[0];
    const dbVersion = Number(userData.token_version || 1);
    if (tokenVersion !== dbVersion) {
      return next(new Error('Session expired. Please log in again.'));
    }

    if(userData.assisted_registration){const payment=await db.query('SELECT status FROM assisted_registrations WHERE user_id=$1',[userId]);if(payment.rows[0]?.status!=='paid')return next(new Error('Registration payment required'));}
    socket.userId = userId;
    socket.userType = userData.user_type || userType;
    next();
  } catch (err) {
    return next(new Error('Invalid or expired token'));
  }
});

const sessionSocketSecurity=require('./services/webSessionSockets');
io.on('connection',sessionSocketSecurity.attach);
if(process.env.NODE_ENV==='production'){
 const listener=sessionSocketSecurity.createRevocationListener({io,db,logger});
 void listener.start();
 process.once('SIGTERM',()=>{void listener.stop();});
 process.once('SIGINT',()=>{void listener.stop();});
}

// Export io and realtime via a shared module instead of global variables
setRealtimeIo(io);
const realtime = configureRealtimeSocket(io);
module.exports = { io, realtime };
