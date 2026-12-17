const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validateRequest = require('../config/middleware/validateRequest');
const messageController = require('../controllers/messageController');
const translationController = require('../controllers/translationController');
const { authenticate } = require('../config/middleware/auth');
const { allowRoles } = require('../config/middleware/roleMiddleware');
const messageAdmins = allowRoles('admin', 'lga_admin', 'super_admin');
const { translationLimiter } = require('../config/middleware/securityRateLimiters');

const contactForms=require('../services/supportContactService');
const {sensitiveActionLimiter}=require('../config/middleware/securityRateLimiters');
router.get('/private-contact-forms',authenticate,contactForms.list);
router.post('/private-contact-forms',authenticate,sensitiveActionLimiter,require('../config/utils/twoFactor').requirePrivilegedMfa,contactForms.create);
router.post('/private-contact-forms/:id',authenticate,sensitiveActionLimiter,param('id').isUUID(),validateRequest,contactForms.submit);
router.get('/private-contact-forms/:id/details',authenticate,param('id').isUUID(),validateRequest,require('../config/utils/twoFactor').requirePrivilegedMfa,contactForms.view);
router.delete('/private-contact-forms/:id',authenticate,sensitiveActionLimiter,param('id').isUUID(),validateRequest,contactForms.withdraw);

// Send message
router.post('/',
  authenticate,
  [
    body('receiver_id').isInt(),
    body('message_text').trim().notEmpty().customSanitizer(v => v.replace(/<[^>]*>/g, '')).isLength({ max: 50000 }),
    body('property_id').optional().isInt(),
    body('subject').optional().isString().trim().customSanitizer(v => v ? v.replace(/<[^>]*>/g, '') : v).isLength({ min: 1, max: 180 }),
    body('message_type').optional().isIn(['general', 'escalation']),
    validateRequest,
  ],
  messageController.sendMessage
);

// Get eligible recipients for current user
router.get('/recipients',
  authenticate,
  messageController.getEligibleRecipients
);

// Get conversations list
router.get('/conversations',
  authenticate,
  messageController.getConversations
);

// Get messages with specific user
router.get('/conversation/:userId',
  authenticate,
  messageController.getConversationWithUser
);

// Get messages for specific property
router.get('/property/:propertyId',
  authenticate,
  messageController.getPropertyMessages
);

// Translate an existing landlord/tenant message on demand
router.post('/:messageId/translate',
  authenticate,
  translationLimiter,
  [
    param('messageId').isInt({ min: 1 }),
    body('target_language').isString().trim().notEmpty().isLength({ max: 20 }),
    validateRequest,
  ],
  translationController.translateMessage
);

// Mark message as read
router.patch('/:messageId/read',
  authenticate,
  messageController.markAsRead
);

// Mark all messages from user as read
router.patch('/conversation/:userId/read-all',
  authenticate,
  messageController.markConversationAsRead
);

// Delete message
router.delete('/:messageId',
  authenticate,
  messageController.deleteMessage
);

// Get unread count
router.get('/unread/count',
  authenticate,
  messageController.getUnreadCount
);

// Escalation feed
router.get('/escalations',
  authenticate,
  messageAdmins,
  messageController.getEscalations
);

// Mark escalation handled
router.patch('/escalations/:messageId/handled',
  authenticate,
  messageAdmins,
  messageController.markEscalationHandled
);

// Convert escalation to tracked ticket
router.post('/escalations/:messageId/ticket',
  authenticate,
  messageAdmins,
  messageController.convertEscalationToTicket
);

// Update escalation ticket status
router.patch('/escalations/:messageId/ticket-status',
  authenticate,
  messageAdmins,
  [
    body('ticket_status').isString().trim().notEmpty(),
    validateRequest,
  ],
  messageController.updateEscalationTicketStatus
);

// Get flagged messages (admin review for suspicious activity)
router.get('/flagged',
  authenticate,
  messageAdmins,
  messageController.getFlaggedMessages
);

// Clear a flagged message (lga/super admin)
router.patch('/flagged/:messageId/clear',
  authenticate,
  messageAdmins,
  [param('messageId').isInt({ min: 1 })],
  validateRequest,
  messageController.clearFlaggedMessage
);

module.exports = router;
