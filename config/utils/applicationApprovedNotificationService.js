const db = require('../middleware/database');
const logger = require('./logger');
const { createNotification } = require('./notificationService');
const { sendApplicationStatusUpdate } = require('./emailService');
const { emitSpokenEvent, EVENT_TYPES } = require('./spokenNotificationService');

const buildApplicationApprovedMessage = (propertyTitle) =>
  `Your application for ${propertyTitle} has been approved. The landlord can now contact you. Open My Applications to see the next step.`;

const loadApprovedApplication = async (applicationId, dbQuery) => {
  const id = Number(applicationId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const { rows } = await dbQuery(
    `SELECT a.id, a.tenant_id, a.status, p.id AS property_id,
            p.title AS property_title, u.email AS tenant_email, u.full_name AS tenant_name
     FROM applications a
     JOIN properties p ON p.id = a.property_id
     JOIN users u ON u.id = a.tenant_id
     WHERE a.id = $1 AND a.status = 'approved'`,
    [id]
  );
  return rows[0] || null;
};

exports.notifyApplicationApproved = async (applicationId, deps = {}) => {
  const dbQuery = deps.dbQuery || db.query;
  const create = deps.createNotification || createNotification;
  const sendEmail = deps.sendApplicationStatusUpdate || sendApplicationStatusUpdate;
  const speak = deps.emitSpokenEvent || emitSpokenEvent;

  try {
    const application = await loadApprovedApplication(applicationId, dbQuery);
    if (!application) return { notified: false, duplicate: false };

    const dedupKey = `application-approved:${application.id}:tenant:${application.tenant_id}`;
    const created = await create(
      application.tenant_id,
      'application_approved',
      'Application approved',
      buildApplicationApprovedMessage(application.property_title),
      '/applications',
      dedupKey
    );
    if (!created) return { notified: false, duplicate: true };

    if (application.tenant_email) {
      try {
        await sendEmail(
          application.tenant_email,
          application.tenant_name,
          application.property_title,
          'approved'
        );
      } catch (error) {
        logger.error('Application approved email error:', error);
      }
    }

    try {
      await speak({
        userId: application.tenant_id,
        eventType: EVENT_TYPES.APPLICATION_APPROVED,
        sourceType: 'application',
        sourceId: application.id,
        dedupKey: `application-approved-spoken:${application.id}:tenant:${application.tenant_id}`,
        title: 'Application approved',
        message: buildApplicationApprovedMessage(application.property_title),
        payload: {
          applicationId: application.id,
          propertyId: application.property_id,
          link: '/applications',
        },
      });
    } catch (error) {
      logger.error('Application approved spoken alert error:', error);
    }

    return { notified: true, duplicate: false };
  } catch (error) {
    logger.error('Application approval notification error:', error);
    return { notified: false, duplicate: false };
  }
};

exports.buildApplicationApprovedMessage = buildApplicationApprovedMessage;
