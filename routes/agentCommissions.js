const express = require('express');
const { body, param } = require('express-validator');
const AgentCommissionController = require('../controllers/agentCommissionController');
const { authenticate } = require('../config/middleware/auth');
const validateRequest = require('../config/middleware/validateRequest');
const {
	commissionRatesSetValidators,
	commissionRatesGetValidators,
} = require('../config/validators/securityValidators');

const router = express.Router();

// Middleware to ensure user is authenticated
router.use(authenticate);

// Admin commission ledger (admin / super admin)
router.get('/admin', AgentCommissionController.listCommissions);

// Get agent earnings summary
router.get('/agents/:agentId/earnings', AgentCommissionController.getEarnings);

// Get commission history
router.get('/agents/:agentId/history', AgentCommissionController.getHistory);

// Record a commission
router.post('/agents/:agentId/commissions', [param('agentId').isInt(), body('amount').isFloat({ min: 0.01, max: 10000000 }), body('transactionType').isIn(['rent','listing','referral','bonus','adjustment','other']), body('landlordId').isInt({ min: 1 }), body('description').optional().isString().trim().isLength({ max: 2000 })], validateRequest, AgentCommissionController.recordCommission);

// Verify a commission (admin only) - supports both /:id/verify and legacy /commissions/:id/verify
router.put('/:commissionId/verify', [param('commissionId').isInt()], validateRequest, AgentCommissionController.verifyCommission);
router.put('/commissions/:commissionId/verify', [param('commissionId').isInt()], validateRequest, AgentCommissionController.verifyCommission);

// Reverse/Adjust a commission (admin only) - supports both /:id/reverse and legacy /commissions/:id/reverse
router.post('/:commissionId/reverse', [param('commissionId').isInt(), body('reason').optional().isString().trim().isLength({ max: 2000 })], validateRequest, AgentCommissionController.reverseCommission);
router.post('/commissions/:commissionId/reverse', [param('commissionId').isInt(), body('reason').optional().isString().trim().isLength({ max: 2000 })], validateRequest, AgentCommissionController.reverseCommission);

// Set commission rates
router.post(
	'/agents/:agentId/commission-rates',
	commissionRatesSetValidators,
	validateRequest,
	AgentCommissionController.setCommissionRate
);

// Get commission rates
router.get(
	'/agents/:agentId/commission-rates',
	commissionRatesGetValidators,
	validateRequest,
	AgentCommissionController.getCommissionRates
);

// Process payout (admin only)
router.post('/payouts', [body('agentIds').isArray({ min: 1 }), body('agentIds.*').isInt(), body('payoutDate').optional().isString().trim()], validateRequest, AgentCommissionController.processPayout);

module.exports = router;
