const ACTIVE_IDEMPOTENT_STATUSES = new Set(['queued', 'sent', 'delivered', 'read']);

function toEpochSeconds(isoValue) {
  const parsed = new Date(isoValue).getTime();
  if (Number.isNaN(parsed)) {
    return '0';
  }

  return String(Math.floor(parsed / 1000));
}

function formatReminderBucket(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hour = String(date.getUTCHours()).padStart(2, '0');
  return `${year}${month}${day}-${hour}`;
}

function createIdempotencyService(notificationsRepository, clock) {
  function computeBucket(meeting, eventType) {
    switch (eventType) {
      case 'meeting_invite':
      case 'meeting_cancelled':
        return toEpochSeconds(meeting.updated_at);
      case 'meeting_reminder':
        return formatReminderBucket(clock.now());
      case 'meeting_starting':
        return toEpochSeconds(meeting.started_at || meeting.updated_at);
      default:
        return toEpochSeconds(clock.now());
    }
  }

  function buildKey(meeting, eventType, recipientUid) {
    return `${meeting.id}:${eventType}:${recipientUid}:${computeBucket(meeting, eventType)}`;
  }

  async function findDuplicate(idempotencyKey) {
    const cutoff = clock.now().getTime() - (24 * 60 * 60 * 1000);
    if (typeof notificationsRepository.findActiveDuplicateByIdempotencyKey === 'function') {
      return notificationsRepository.findActiveDuplicateByIdempotencyKey(
        idempotencyKey,
        ACTIVE_IDEMPOTENT_STATUSES,
        new Date(cutoff).toISOString()
      );
    }

    return (await notificationsRepository.list()).find((notification) => {
      if (notification.idempotency_key !== idempotencyKey) {
        return false;
      }

      if (!ACTIVE_IDEMPOTENT_STATUSES.has(notification.status)) {
        return false;
      }

      return new Date(notification.created_at).getTime() >= cutoff;
    }) || null;
  }

  return {
    buildKey,
    findDuplicate,
  };
}

module.exports = {
  createIdempotencyService,
};
