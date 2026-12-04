const db = require('../middleware/database');
const logger = require('./logger');

/**
 * One number for the whole platform.
 *
 * The app icon badge, the web top-bar badge and the in-app badge all read from
 * here, so a person sees the same count everywhere. It is the sum of everything
 * unread that is waiting for them: support/app notifications plus unread direct
 * messages. Opening any one of them reduces the number by one.
 */

const safeCount = async (sql, params, label, q = db) => {
  try {
    const result = await q.query(sql, params);
    const value = Number(result.rows[0]?.count || 0);
    return Number.isFinite(value) ? value : 0;
  } catch (error) {
    // A missing table must never blank the badge; log and treat as zero.
    logger.warn(`Unread activity (${label}) failed: ${error.message}`);
    return 0;
  }
};

const countUnreadNotifications = (userId, q = db) =>
  safeCount(
    'SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [userId],
    'notifications', q
  );

const countUnreadMessages = (userId, q = db) =>
  safeCount(
    'SELECT COUNT(*)::int AS count FROM messages WHERE receiver_id = $1 AND is_read = FALSE',
    [userId],
    'messages', q
  );

const countNotificationBreakdown = async (userId, q) => {
  try {
    const result = await q.query(
      "SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE type = 'missed_call')::int AS missed_count FROM notifications WHERE user_id = $1 AND is_read = FALSE",
      [userId]
    );
    const count = Math.max(0, Number(result.rows[0]?.count) || 0);
    return { count, missed: Math.min(count, Math.max(0, Number(result.rows[0]?.missed_count) || 0)) };
  } catch (error) {
    logger.warn(`Unread activity (notification breakdown) failed: ${error.message}`);
    return { count: 0, missed: 0 };
  }
};

exports.getUnreadActivityCount = async (userId, q = db) => {
  if (!userId) {
    return { total: 0, unreadNotifications: 0, unreadMessages: 0, unreadMissedCalls: 0, unreadOtherUpdates: 0, asOf: Date.now() };
  }

  const asOf = Date.now();
  const [notifications, unreadMessages] = await Promise.all([
    countNotificationBreakdown(userId, q),
    countUnreadMessages(userId, q),
  ]);
  const unreadNotifications = notifications.count;
  const unreadMissedCalls = notifications.missed;

  return {
    total: unreadNotifications + unreadMessages,
    unreadNotifications,
    unreadMessages,
    unreadMissedCalls,
    unreadOtherUpdates: unreadNotifications - unreadMissedCalls,
    asOf,
  };
};

/**
 * The badge number to attach to a push payload. Called at send time so the
 * number that arrives while the app is closed is the real count, not a
 * hard-coded 1.
 */
exports.getPushBadgeCount = async (userId, q = db) => {
  const { total } = await exports.getUnreadActivityCount(userId, q);
  return total;
};

exports.countUnreadNotifications = countUnreadNotifications;
exports.countUnreadMessages = countUnreadMessages;

// Invalidate the authenticated recipient's unread snapshot on every worker.
// No message text or private details are sent over this internal relay.
exports.publishUnreadActivityChanged = async (userId, q = db, emit = require('./realtimeEmitter').emitToUser) => {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) return;
  emit(id, 'unread:changed', {});
  if (process.env.NODE_ENV === 'production' || q !== db) {
    try {
      await q.query("SELECT pg_notify('rentalhub_unread_activity',$1)", [String(id)]);
    } catch (error) {
      logger.warn('Unread activity relay unavailable:', error.message);
    }
  }
};
