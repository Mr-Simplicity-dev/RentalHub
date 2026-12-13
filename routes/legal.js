const express = require('express');
const { body, param } = require('express-validator');
const router = express.Router();

const disputeController = require('../controllers/disputeController');
const legalController = require('../controllers/legalController');

const { authenticate, requireNotImpersonating } = require('../config/middleware/auth');
const { allowRoles } = require('../config/middleware/roleMiddleware');
const { canLawyerAccessProperty } = require('../config/middleware/legalAccessMiddleware');
const audit = require('../config/middleware/auditMiddleware');
const validateRequest = require('../config/middleware/validateRequest');
const { grantLawyerAccessValidators } = require('../config/validators/securityValidators');

const sharedCaseContactGuard=async(req,res,next)=>{try{await require('../services/contactPolicyService').enforce({userId:req.user.id,channel:'dispute',contextKey:req.params.disputeId,texts:[req.body.resolution_note,req.body.resolution,req.body.lawyer_summary,req.body.summary]});next();}catch(error){if(error.code==='CONTACT_SHARING_BLOCKED')return res.status(400).json({success:false,code:error.code,message:error.message});next(error);}};
const LAWYER_ROLES = ['lawyer', 'state_lawyer', 'zonal_lawyer', 'super_lawyer'];

const INTERNAL_LEGAL_ACCESS_ROLES = [
  'super_admin',
  'super_support_admin',
  'super_lawyer',
  'super_transportation_admin',
  'super_fumigation_admin',
  'super_financial_admin',
  'lga_support_admin',
  'state_support_admin',
  'zonal_admin',
  'zonal_support_admin',
];

/* ---------------------------------------------------
   Public Treated-Cases Showcase (anonymized)
--------------------------------------------------- */

router.get(
  '/treated-cases',
  legalController.getTreatedCases
);

/* ---------------------------------------------------
   Internal Lawyer + Case Directory (scoped)
--------------------------------------------------- */

router.get(
  '/lawyer-directory',
  authenticate,
  legalController.getInternalLawyerDirectory
);

/* ---------------------------------------------------
   Platform Lawyer Directory (internal only)
--------------------------------------------------- */

router.get(
  '/directory',
  authenticate,
  allowRoles(...INTERNAL_LEGAL_ACCESS_ROLES),
  legalController.getPublicLawyerDirectory
);

router.get(
  '/directory/full',
  authenticate,
  allowRoles(...INTERNAL_LEGAL_ACCESS_ROLES),
  legalController.getUnlockedLawyerDirectory
);

router.get(
  '/platform-lawyer-program',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  legalController.getPlatformLawyerProgram
);

router.post(
  '/platform-lawyer-program/apply',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  [body('experience').optional().isString().trim().isLength({ max: 5000 }), body('reason').optional().isString().trim().isLength({ max: 5000 })],
  validateRequest,
  legalController.applyToPlatformLawyerProgram
);


/* ---------------------------------------------------
   Get Properties Accessible To Lawyer
--------------------------------------------------- */

router.get(
  '/properties',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('view_authorized_properties', 'property'),
  legalController.getAuthorizedProperties
);


/* ---------------------------------------------------
   Get Disputes For A Property
--------------------------------------------------- */

router.get(
  '/property/:propertyId/disputes',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  canLawyerAccessProperty,
  audit('view_property_disputes', 'property'),
  disputeController.getDisputes
);


/* ---------------------------------------------------
   Resolve Dispute
--------------------------------------------------- */

router.patch(
  '/disputes/:disputeId/resolve',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('resolve_dispute', 'dispute'),
  [param('disputeId').isInt(), body('resolution').optional().isString().trim().isLength({ max: 5000 })],
  validateRequest,
  sharedCaseContactGuard,
  legalController.resolveDispute
);

/* ---------------------------------------------------
   Grant Lawyer Access (Tenant / Landlord)
--------------------------------------------------- */

router.post(
  '/grant-access',
  authenticate,
  allowRoles('tenant', 'landlord'),
  grantLawyerAccessValidators,
  validateRequest,
  audit('grant_lawyer_access', 'property'),
  legalController.grantLawyerAccess
);

router.get(
  '/audit-logs',
  authenticate,
  allowRoles('admin', 'super_admin', ...LAWYER_ROLES),
  legalController.getLegalAuditLogs
);

/* ---------------------------------------------------
   Lawyer Evidence Verification
--------------------------------------------------- */

router.patch(
  '/disputes/:disputeId/evidence/:evidenceId/verify',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('verify_evidence', 'evidence'),
  [param('disputeId').isInt(), param('evidenceId').isInt(), body('status').optional().isString().trim().isLength({ max: 50 })],
  validateRequest,
  legalController.verifyEvidence
);

router.get(
  '/disputes/:disputeId/evidence/verification',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('view_evidence_verification', 'dispute'),
  legalController.getEvidenceVerification
);

/* ---------------------------------------------------
   Lawyer Case Notes
--------------------------------------------------- */

router.post(
  '/disputes/:disputeId/notes',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('create_case_note', 'dispute'),
  [param('disputeId').isInt(), body('content').isString().trim().isLength({ min: 1, max: 10000 })],
  validateRequest,
  legalController.createCaseNote
);

router.get(
  '/disputes/:disputeId/notes',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('view_case_notes', 'dispute'),
  legalController.getCaseNotes
);

router.patch(
  '/disputes/:disputeId/notes/:noteId',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('update_case_note', 'dispute'),
  [param('disputeId').isInt(), param('noteId').isInt(), body('content').optional().isString().trim().isLength({ max: 10000 })],
  validateRequest,
  legalController.updateCaseNote
);

router.delete(
  '/disputes/:disputeId/notes/:noteId',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('delete_case_note', 'dispute'),
  [param('disputeId').isInt(), param('noteId').isInt()],
  validateRequest,
  legalController.deleteCaseNote
);

router.patch(
  '/disputes/:disputeId/summary',
  authenticate,
  allowRoles(...LAWYER_ROLES),
  audit('update_dispute_summary', 'dispute'),
  [param('disputeId').isInt(), body('summary').optional().isString().trim().isLength({ max: 10000 })],
  validateRequest,
  sharedCaseContactGuard,
  legalController.updateDisputeSummary
);

/* ---------------------------------------------------
   Legal Protection Coverage & Support Requests
--------------------------------------------------- */

router.get(
  '/coverage-status',
  authenticate,
  legalController.getCoverageStatus
);

router.get(
  '/my-requests',
  authenticate,
  legalController.getMySupportRequests
);

router.post(
  '/request-help',
  authenticate,
  [body('description').customSanitizer((value, { req }) => value ?? req.body.message).isString().trim().isLength({ min: 1, max: 5000 }), body('subject').optional().isString().trim().isLength({ max: 500 })],
  validateRequest,
  legalController.submitSupportRequest
);

const transfers=require('../services/lawyerTransfers');
const transferMfa=require('../config/utils/twoFactor').requirePrivilegedMfa;
const transferId=value=>{const id=Number(value);return Number.isInteger(id)&&id>0&&id<=2147483647?id:null;};
const transferError=(res,next,error)=>error.status?res.status(error.status).json({success:false,message:error.message}):next(error);
router.get('/internal/lawyer-transfers', authenticate, requireNotImpersonating, async(req,res,next)=>{
  try {res.set('Cache-Control','no-store');res.json({success:true,data:await transfers.list(req.user),can_review:req.user.user_type==='super_admin'});}
  catch(error){return transferError(res,next,error);}
});
router.get('/internal/lawyer-transfers/candidates/:id', authenticate, requireNotImpersonating, async(req,res,next)=>{
  try {const id=transferId(req.params.id);if(!id)return res.status(400).json({message:'Enter a valid customer ID.'});
    res.set('Cache-Control','no-store');res.json({success:true,data:await transfers.getCandidates(req.user,id)});}
  catch(error){return transferError(res,next,error);}
});
router.post('/internal/lawyer-transfers', authenticate, requireNotImpersonating, transferMfa, async(req,res,next)=>{
  try {const client=transferId(req.body.client_id),target=transferId(req.body.lawyer_id),note=typeof req.body.reason==='string'?req.body.reason.trim().slice(0,1000):'';
    if(!client||!target||!note)return res.status(400).json({message:'Choose a customer, lawyer and reason.'});
    res.status(201).json({success:true,data:await transfers.propose(req.user,client,target,note)});}
  catch(error){return transferError(res,next,error);}
});
router.patch('/internal/lawyer-transfers/:id', authenticate, requireNotImpersonating, transferMfa, async(req,res,next)=>{
  try {const id=transferId(req.params.id), {decision}=req.body,note=typeof req.body.note==='string'?req.body.note.trim().slice(0,1000):'';
    if(!id||!['approved','rejected'].includes(decision)||!note)return res.status(400).json({message:'Choose a decision and enter a reason.'});
    res.json({success:true,data:await transfers.review(req.user,id,decision,note)});}
  catch(error){return transferError(res,next,error);}
});
module.exports = router;
