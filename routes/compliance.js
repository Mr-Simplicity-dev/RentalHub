const express = require('express');
const router = express.Router();
const { authenticate } = require('../config/middleware/auth');
const { allowRoles } = require('../config/middleware/roleMiddleware');
const complianceController = require('../controllers/complianceController');
const { requirePrivilegedMfa } = require('../config/utils/twoFactor');

router.get(
  '/overview',
  authenticate,
  allowRoles('super_admin','financial_admin','super_financial_admin'),
  requirePrivilegedMfa,
  complianceController.getComplianceOverview
);

router.get(
  '/risk-trend',
  authenticate,
  allowRoles('super_admin','financial_admin','super_financial_admin'),
  requirePrivilegedMfa,
  complianceController.getRiskTrend
);

module.exports = router;