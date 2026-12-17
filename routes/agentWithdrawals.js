const express = require('express');
const { body, param } = require('express-validator');
const AgentWithdrawalController = require('../controllers/agentWithdrawalController');
const { authenticate } = require('../config/middleware/auth');
const { requireAdminOrSuperAdmin } = require('../config/middleware/requireAdminOrSuperAdmin');
const validateRequest = require('../config/middleware/validateRequest');
const { criticalFinanceOpsLimiter } = require('../config/middleware/securityRateLimiters');
const { requireWithdrawalFactor } = require('../config/utils/twoFactor');
const audit = require('../config/middleware/auditMiddleware');
const {
	withdrawalCreateValidators,
	withdrawalQueryValidators,
	withdrawalSummaryValidators,
} = require('../config/validators/securityValidators');

const router = express.Router();

// All routes require authentication
router.use(authenticate);

/**
 * Agent Withdrawal Request Routes
 */

// Create withdrawal request
router.post(
	'/agents/:agentId/withdrawal-requests',
	criticalFinanceOpsLimiter,
	withdrawalCreateValidators,
	validateRequest,
	audit('withdrawal.create', 'agent_withdrawal'),
	requireWithdrawalFactor,
	AgentWithdrawalController.createWithdrawalRequest
);

// Get withdrawal requests
router.get(
	'/agents/:agentId/withdrawal-requests',
	withdrawalQueryValidators,
	validateRequest,
	AgentWithdrawalController.getWithdrawalRequests
);

// Get withdrawal summary
router.get(
	'/agents/:agentId/withdrawal-summary',
	withdrawalSummaryValidators,
	validateRequest,
	AgentWithdrawalController.getWithdrawalSummary
);

// Approve withdrawal (admin only)
router.post('/withdrawals/:withdrawalId/approve', [param('withdrawalId').isInt(), body('note').optional().isString().trim().isLength({ max: 1000 })], validateRequest, requireAdminOrSuperAdmin, criticalFinanceOpsLimiter, audit('withdrawal.approve', 'agent_withdrawal'), requireWithdrawalFactor, AgentWithdrawalController.approveWithdrawal);

// Reject withdrawal (admin only)
router.post('/withdrawals/:withdrawalId/reject', [param('withdrawalId').isInt(), body('reason').optional().isString().trim().isLength({ max: 1000 })], validateRequest, requireAdminOrSuperAdmin, criticalFinanceOpsLimiter, audit('withdrawal.reject', 'agent_withdrawal'), AgentWithdrawalController.rejectWithdrawal);

// Mark as processing (admin only)
router.post('/withdrawals/:withdrawalId/mark-processing', [param('withdrawalId').isInt(), body('note').optional().isString().trim().isLength({ max: 1000 })], validateRequest, requireAdminOrSuperAdmin, criticalFinanceOpsLimiter, audit('withdrawal.mark_processing', 'agent_withdrawal'), requireWithdrawalFactor, AgentWithdrawalController.markAsProcessing);

// Mark as completed (admin only)
router.post('/withdrawals/:withdrawalId/mark-completed', [param('withdrawalId').isInt(), body('note').optional().isString().trim().isLength({ max: 1000 })], validateRequest, requireAdminOrSuperAdmin, criticalFinanceOpsLimiter, audit('withdrawal.mark_completed', 'agent_withdrawal'), requireWithdrawalFactor, AgentWithdrawalController.markAsCompleted);

module.exports = router;
