const express = require("express");
const { assertBcryptPasswordLength } = require('../config/utils/passwordPolicy');
const router = express.Router();
const { body, param } = require('express-validator');
const { authenticate } = require("../config/middleware/auth");
const { requireAdmin } = require('../config/middleware/requireAdmin');
const { requireAdminOrSuperAdmin } = require('../config/middleware/requireAdminOrSuperAdmin');
const adminController = require('../controllers/adminController');
const evidenceVerificationController = require('../controllers/evidenceVerification.controller');
const { allowRoles } = require('../config/middleware/roleMiddleware');
const superAdminOnly = require('../config/middleware/superAdminOnly');
const validateRequest = require('../config/middleware/validateRequest');
const { CREATABLE_ADMIN_ROLES, GENERAL_ADMIN_LABELS } = require('../config/utils/roleHierarchy');
const { ZONES } = require('../config/utils/territorialZones');
const logger = require('../config/utils/logger');


/**
 * AUTH
 * All admin routes require authentication
 */
router.use(authenticate);
router.get('/capacity',superAdminOnly,require('../config/utils/twoFactor').requirePrivilegedMfa,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try { const db=require('../config/middleware/database'), guard=require('../config/utils/propertyTourCapacityGuard'), os=require('node:os'), fs=require('node:fs');
    const queue=(await db.query("SELECT status,COUNT(*)::int AS count FROM property_tour_jobs GROUP BY status")).rows;
    const completed=(await db.query("SELECT COUNT(*)::int AS count FROM property_tour_jobs WHERE status='done' AND updated_at>NOW()-INTERVAL '24 hours'")).rows[0]?.count||0;
    const calls=(await db.query("SELECT call_type,COUNT(*)::int AS count FROM call_sessions WHERE status IN ('ringing','accepted') GROUP BY call_type")).rows;
    let relayGroups=0;try{const cfg=JSON.parse(fs.readFileSync('/etc/rentalhub/turn.json','utf8'));relayGroups=Array.isArray(cfg.relays)?cfg.relays.filter(r=>r?.secret&&r?.urls?.length).length:cfg.urls?.length&&cfg.secret?1:0;}catch{}
    if(process.env.TURN_URL)relayGroups=1;
    const relay=require('../config/utils/callRelayCapacity').localRelayCapacity();
    const quality=await require('../services/callCapacityService').getQualitySummary().catch(()=>null);
    const videoReady=guard.canStartTour()&&!require('../services/callCapacityService').isCallPressure({relay,active:quality?.relay_endpoints,relayRate:quality?.sampled_relay_outgoing_bps});
    const resources=require('../config/utils/serviceResourceMetrics').readServiceResources();
    const warning=!videoReady||Number(quality?.avg_loss_percent)>5||(process.env.PROPERTY_TOUR_EXTERNAL_WORKERS==='true'&&(!resources.worker||['stale','degraded','stopped'].includes(resources.worker.status)));
    return res.json({success:true,data:{queue,calls,relay,quality,warning,resources,completed_24h:completed,relay_groups:relayGroups,cpu_cores:os.cpus().length,load_1m:os.loadavg()[0],available_memory_mb:Math.floor(guard.availableMemoryBytes()/1048576),available_disk_mb:Math.floor(guard.availableDiskBytes()/1048576),video_capacity_available:videoReady,external_video_workers:process.env.PROPERTY_TOUR_EXTERNAL_WORKERS==='true'}});
  }catch{return res.status(503).json({success:false,message:'Capacity status temporarily unavailable.'});}
});
router.get('/background-jobs',superAdminOnly,require('../config/utils/twoFactor').requirePrivilegedMfa,async(req,res)=>{
 res.set('Cache-Control','no-store');try{const db=require('../config/middleware/database');const leader=(await db.query("SELECT * FROM background_job_runtime WHERE app='rentalhub'")).rows[0]||null;const jobs=leader?(await db.query('SELECT * FROM background_job_status WHERE registered_by=$1 ORDER BY job_key',[leader.owner_id])).rows:[];res.json({success:true,data:{leader,jobs,healthy:!!leader&&leader.status==='leader'&&Date.now()-new Date(leader.heartbeat_at).getTime()<45000}});}catch(e){res.status(503).json({message:'Background job status is temporarily unavailable.'});}
});

router.get('/payment-reconciliation', superAdminOnly, require('../config/utils/twoFactor').requirePrivilegedMfa, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const data = await require('../services/paystackSettlementChecks').reviewStatus();
    res.json({ success: true, data });
  } catch {
    res.status(503).json({ success: false, message: 'Payment reconciliation is temporarily unavailable.' });
  }
});

router.patch('/users/:id/identity-flags/:flagId/review',superAdminOnly,require('../config/utils/twoFactor').requirePrivilegedMfa,async(req,res)=>{
  const note=String(req.body?.note || '').trim();
  if(note.length<10 || note.length>2000)return res.status(400).json({success:false,message:'Write a review note of 10–2000 characters.'});
  if(Number(req.params.id)===Number(req.user.id))return res.status(403).json({success:false,message:'You cannot review your own identity.'});
  const db=require('../config/middleware/database');const client=await db.connect();
  try{
    await client.query('BEGIN');
    const result=await client.query("UPDATE identity_review_flags SET status='reviewed',reviewed_by=$3,review_note=$4,reviewed_at=NOW() WHERE id=$1 AND user_id=$2 AND status='pending' RETURNING id",[req.params.flagId,req.params.id,req.user.id,note]);
    if(!result.rows.length){await client.query('ROLLBACK');return res.status(404).json({success:false,message:'Pending flag not found.'});}
    await client.query("INSERT INTO audit_logs(actor_id,action,target_type,target_id,metadata) VALUES($1,'IDENTITY_FLAG_REVIEWED','user',$2,$3)",[req.user.id,req.params.id,JSON.stringify({flag_id:result.rows[0].id,note})]);
    await client.query('COMMIT');return res.json({success:true,message:'Review recorded. This does not approve the account.'});
  }catch(error){await client.query('ROLLBACK');return res.status(500).json({success:false,message:'Could not record the review.'});}finally{client.release();}
});

/**
 * =========================
 * DASHBOARD
 * =========================
 */
router.get('/stats', requireAdminOrSuperAdmin, adminController.getStats);
router.get('/properties/:id/updates', requireAdminOrSuperAdmin, adminController.getPropertyUpdateRequests);
router.patch('/properties/:id/updates/:requestId', requireAdminOrSuperAdmin, require('../config/middleware/securityRateLimiters').sensitiveActionLimiter, adminController.reviewPropertyUpdate);

/**
 * =========================
 * USERS
 * =========================
  */
router.get('/users', requireAdminOrSuperAdmin, adminController.getAllUsers);
router.get('/users/:id', requireAdminOrSuperAdmin, adminController.getUserById);
router.post('/users/:id/assign-agent',
  [param('id').isInt(), body('agent_email').isEmail(), body('agent_full_name').isString().trim().isLength({ min: 1, max: 200 }), body('agent_phone').isString().trim().isLength({ min: 5, max: 20 })],
  validateRequest,
  requireAdminOrSuperAdmin, adminController.assignAgentToLandlord);
router.patch('/users/:id/verify',
  [param('id').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })],
  validateRequest,
  requireAdminOrSuperAdmin, adminController.verifyUser);
router.delete('/users/:id',
  [param('id').isInt()],
  validateRequest,
  requireAdminOrSuperAdmin, adminController.deleteUser);

/**
 * =========================
 * VERIFICATIONS
 * =========================
 */
router.get(
  '/verifications/pending',
  requireAdmin,
  adminController.getPendingVerifications
);

router.get('/role-contract', superAdminOnly, (req, res) => res.json({
  success: true,
  data: { creatable_roles: CREATABLE_ADMIN_ROLES, general_role_labels: GENERAL_ADMIN_LABELS, zones: ZONES },
}));

router.post(
  '/verifications/:id/approve',
  requireAdmin,
  adminController.approveVerification
);

router.post(
  '/verifications/:id/reject',
  requireAdmin,
  adminController.rejectVerification
);

/**
 * =========================
 * PROPERTIES (NEW + UPDATED)
 * =========================
 */

// ✅ All properties (admin view)
router.get(
  '/properties',
  requireAdminOrSuperAdmin,
  adminController.getAllProperties
);



// ✅ Pending properties (approval queue)
router.get(
  '/properties/pending',
  requireAdminOrSuperAdmin,
  adminController.getPendingProperties
);

// ✅ Single property
router.get(
  '/properties/:id',
  requireAdminOrSuperAdmin,
  adminController.getPropertyById
);

router.patch('/properties/:id/marketing-review', requireAdminOrSuperAdmin, require('../config/middleware/securityRateLimiters').sensitiveActionLimiter, adminController.reviewPropertyMarketingVideo);

// ✅ Approve property
router.patch(
  '/properties/:id/approve',
  requireAdminOrSuperAdmin,
  adminController.approveProperty
);

// ❌ Reject property
router.patch(
  '/properties/:id/reject',
  requireAdminOrSuperAdmin,
  adminController.rejectProperty
);

router.patch(
  '/properties/:id/unlist',
  [param('id').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })],
  validateRequest,
  requireAdminOrSuperAdmin,
  adminController.unlistProperty
);

router.patch(
  '/properties/:id/relist',
  [param('id').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })],
  validateRequest,
  requireAdminOrSuperAdmin,
  adminController.relistProperty
);

router.patch(
  '/properties/:id/feature',
  [param('id').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })],
  validateRequest,
  requireAdminOrSuperAdmin,
  adminController.featureProperty
);

router.patch(
  '/properties/:id/unfeature',
  [param('id').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })],
  validateRequest,
  requireAdminOrSuperAdmin,
  adminController.unfeatureProperty
);

router.post(
  '/properties/:id/rebuild-tour',
  [param('id').isInt()],
  validateRequest,
  requireAdminOrSuperAdmin,
  adminController.rebuildPropertyTour
);

/**
 * =========================
 * APPLICATIONS
 * =========================
 */
router.get(
  '/applications',
  requireAdminOrSuperAdmin,
  adminController.getAllApplications
);

router.get(
  '/applications/:id',
  requireAdminOrSuperAdmin,
  adminController.getApplicationById
);

router.post(
  '/applications/:id/approve',
  [param('id').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })],
  validateRequest,
  requireAdminOrSuperAdmin,
  adminController.approveApplication
);

router.post(
  '/applications/:id/reject',
  [param('id').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })],
  validateRequest,
  requireAdminOrSuperAdmin,
  adminController.rejectApplication
);


router.get(
  '/ledger/verify',
  authenticate,
  allowRoles('admin','super_admin'),
  adminController.verifyLedgerIntegrity
);

router.post(
  '/create-admin',
  [
    body('email').isEmail().normalizeEmail(),
    body('phone').isString().trim().isLength({ min: 5, max: 20 }),
    body('full_name').isString().trim().isLength({ min: 1, max: 200 }),
    body('password').hide().custom(assertBcryptPasswordLength).bail().isLength({ min: 8 }),
    body('user_type').isString().trim().isIn(CREATABLE_ADMIN_ROLES),
    body('assigned_state').optional().isString().trim().isLength({ max: 200 }),
    body('assigned_city').optional().isString().trim().isLength({ max: 200 }),
    body('assigned_zone').optional().isString().trim().isLength({ max: 50 }),
  ],
  validateRequest,
  authenticate,
  superAdminOnly,
  adminController.createAdmin
);

router.get(
  '/evidence-verifications',
  requireAdminOrSuperAdmin,
  evidenceVerificationController.adminGetVerificationLogs
);

/**
 * =========================
 * REGISTRATION ABANDONMENT & RECOVERY
 * =========================
 */
const {
  getAbandonedRegistrationsSummary,
  expireAbandonedRegistrations,
  reconcileRegisteredUsers,
} = require('../jobs/registrationReminderJobs');

router.get('/registrations/abandoned', requireAdminOrSuperAdmin, async (req, res) => {
  try {
    const summary = await getAbandonedRegistrationsSummary();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const statusFilter = req.query.status || 'pending'; // 'pending' | 'abandoned' | 'all'

    const db = require('../config/middleware/database');
    const whereClause =
      statusFilter === 'all'
        ? `WHERE trp.registered_user_id IS NULL`
        : `WHERE trp.payment_status = $1 AND trp.registered_user_id IS NULL`;
    const queryParams = statusFilter === 'all' ? [limit, offset] : [statusFilter, limit, offset];

    const records = await db.query(
      `SELECT trp.id, trp.user_type, trp.email, trp.phone, trp.full_name, trp.amount, trp.currency,
              trp.transaction_reference, trp.payment_status, trp.reminder_sent_at,
              COALESCE(trp.reminder_count, 0) AS reminder_count, trp.abandoned_at, trp.created_at
       FROM tenant_registration_payments trp
       ${whereClause}
       ORDER BY trp.created_at DESC
       LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`,
      queryParams
    );

    res.json({
      success: true,
      data: {
        summary,
        records: records.rows || [],
        pagination: { page, limit },
      },
    });
  } catch (error) {
    (req.logger || logger).error('Failed to get abandoned registrations', { error: error.message });
    res.status(500).json({ success: false, message: 'Failed to get abandoned registrations' });
  }
});

router.post('/registrations/abandoned/expire', requireAdminOrSuperAdmin, async (req, res) => {
  try {
    const reconciled = await reconcileRegisteredUsers();
    const expired = await expireAbandonedRegistrations();
    const summary = await getAbandonedRegistrationsSummary();

    res.json({
      success: true,
      message: `Reconciled ${reconciled} registrations and expired ${expired} abandoned registrations`,
      data: { reconciled, expired, summary },
    });
  } catch (error) {
    (req.logger || logger).error('Failed to expire abandoned registrations', { error: error.message });
    res.status(500).json({ success: false, message: 'Failed to expire abandoned registrations' });
  }
});

module.exports = router;

