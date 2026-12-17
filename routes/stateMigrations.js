const express = require('express');
const { body, param } = require('express-validator');
const router = express.Router();
const { authenticate } = require('../config/middleware/auth');
const stateMigrationController = require('../controllers/stateMigrationController');
const validateRequest = require('../config/middleware/validateRequest');
const { allowRoles } = require('../config/middleware/roleMiddleware');
const supportReviewers = allowRoles('state_support_admin', 'super_support_admin', 'super_admin');

router.use(authenticate);

router.post('/request', [body('target_state_id').optional().isInt(), body('reason').optional().isString().trim().isLength({ max: 2000 })], validateRequest, stateMigrationController.createMyMigrationRequest);
router.get('/my', stateMigrationController.getMyMigrationRequests);
router.get('/support/queue', supportReviewers, stateMigrationController.listSupportQueue);
router.get('/support/audit', supportReviewers, stateMigrationController.getMigrationAuditLogs);
router.patch('/:requestId/support-review', supportReviewers, [param('requestId').isInt(), body('decision').optional().isString().trim().isLength({ max: 1000 })], validateRequest, stateMigrationController.reviewMigrationByDirection);
router.patch('/:requestId/super-review', supportReviewers, [param('requestId').isInt(), body('decision').optional().isString().trim().isLength({ max: 1000 })], validateRequest, stateMigrationController.superSupportFinalReview);

module.exports = router;
