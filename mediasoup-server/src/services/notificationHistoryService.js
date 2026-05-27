const { createHttpError } = require('../lib/httpErrors');

const SENDER_ROLES = new Set(['superuser', 'hospital', 'attendant', 'proctor']);

function toPublicNotification(notification) {
  if (!notification) {
    return notification;
  }

  const { provider_raw_response, ...publicNotification } = notification;
  return publicNotification;
}

function parseLimit(rawLimit) {
  const parsed = Number(rawLimit || 50);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 50;
  }

  return Math.min(parsed, 100);
}

function parseCursor(rawCursor) {
  const parsed = Number(rawCursor || 0);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }

  return parsed;
}

function createNotificationHistoryService(deps) {
  const { notificationsRepository, meetingRecipientsService } = deps;

  function canViewAll(currentUser) {
    return SENDER_ROLES.has(currentUser.role);
  }

  async function listMeetingNotifications(meetingId, query, currentUser) {
    const meeting = await meetingRecipientsService.resolveMeeting(meetingId);
    const isSenderRole = canViewAll(currentUser);
    const isRecipient = meetingRecipientsService.isMeetingParticipant(meeting, currentUser.uid);

    if (!isSenderRole && !isRecipient) {
      throw createHttpError(403, 'forbidden', 'Insufficient role');
    }

    let items = await notificationsRepository.listByMeetingId(meetingId);
    if (query?.event_type) {
      items = items.filter((item) => item.event_type === query.event_type);
    }

    if (!isSenderRole) {
      items = items.filter((item) => item.recipient_uid === currentUser.uid);
    }

    const limit = parseLimit(query?.limit);
    const cursor = parseCursor(query?.cursor);
    const paged = items.slice(cursor, cursor + limit);
    const nextCursor = cursor + limit < items.length ? String(cursor + limit) : null;

    return {
      items: paged.map(toPublicNotification),
      next_cursor: nextCursor,
    };
  }

  async function getNotificationById(notificationId, currentUser) {
    const notification = await notificationsRepository.findById(notificationId);
    if (!notification) {
      throw createHttpError(404, 'notification_not_found', 'Notification not found');
    }

    if (canViewAll(currentUser) || notification.recipient_uid === currentUser.uid) {
      return toPublicNotification(notification);
    }

    throw createHttpError(403, 'forbidden', 'Insufficient role');
  }

  return {
    listMeetingNotifications,
    getNotificationById,
  };
}

module.exports = {
  createNotificationHistoryService,
  SENDER_ROLES,
};
