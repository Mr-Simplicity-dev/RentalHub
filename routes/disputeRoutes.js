const express = require('express');
const { param } = require('express-validator');
const router = express.Router();
const { authenticate } = require('../config/middleware/auth');
const { allowRoles } = require('../config/middleware/roleMiddleware');
const disputeController = require('../controllers/disputeController');
const courtBundleController = require('../controllers/courtBundleController');
const validateRequest = require('../config/middleware/validateRequest');
const { canAccessDispute } = require('../config/middleware/disputeAccessMiddleware');

router.post(
  '/:disputeId/seal',
  authenticate,
  allowRoles('admin','lawyer','super_admin'),
  canAccessDispute,
  [param('disputeId').isInt()],
  validateRequest,
  disputeController.sealDispute
);



router.get(
  '/:disputeId/court-bundle',
  authenticate,
  allowRoles('admin','lawyer','super_admin'),
  canAccessDispute,
  [param('disputeId').isInt()],
  validateRequest,
  courtBundleController.downloadCourtBundle
);

module.exports = router;