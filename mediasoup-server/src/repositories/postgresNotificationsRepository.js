const crypto = require('crypto');
const { and, desc, eq } = require('drizzle-orm');
const { notifications } = require('../db/schema');

function createId() {
  if (typeof crypto.randomUUID === 'function') {
    return `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }

  return `ntf_${crypto.randomBytes(6).toString('hex')}`;
}

function toDomainNotification(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    channel: row.channel,
    event_type: row.eventType,
    meeting_id: row.meetingId,
    recipient_uid: row.recipientUid,
    recipient_phone_e164: row.recipientPhoneE164,
    idempotency_key: row.idempotencyKey,
    status: row.status,
    triggered_by: row.triggeredBy,
    triggered_by_uid: row.triggeredByUid || null,
    provider_message_id: row.providerMessageId || null,
    provider_error_code: row.providerErrorCode || null,
    provider_error_message: row.providerErrorMessage || null,
    provider_raw_response: row.providerRawResponse || null,
    created_at: row.createdAt,
    sent_at: row.sentAt || null,
    delivered_at: row.deliveredAt || null,
    read_at: row.readAt || null,
    failed_at: row.failedAt || null,
  };
}

function toInsertRecord(record) {
  return {
    id: record.id || createId(),
    channel: record.channel,
    eventType: record.event_type,
    meetingId: record.meeting_id,
    recipientUid: record.recipient_uid,
    recipientPhoneE164: record.recipient_phone_e164,
    idempotencyKey: record.idempotency_key,
    status: record.status,
    triggeredBy: record.triggered_by,
    triggeredByUid: record.triggered_by_uid || null,
    providerMessageId: record.provider_message_id || null,
    providerErrorCode: record.provider_error_code || null,
    providerErrorMessage: record.provider_error_message || null,
    providerRawResponse: record.provider_raw_response || null,
    createdAt: record.created_at,
    sentAt: record.sent_at || null,
    deliveredAt: record.delivered_at || null,
    readAt: record.read_at || null,
    failedAt: record.failed_at || null,
  };
}

function toUpdatePatch(patch) {
  const nextPatch = {};

  if (Object.prototype.hasOwnProperty.call(patch, 'channel')) nextPatch.channel = patch.channel;
  if (Object.prototype.hasOwnProperty.call(patch, 'event_type')) nextPatch.eventType = patch.event_type;
  if (Object.prototype.hasOwnProperty.call(patch, 'meeting_id')) nextPatch.meetingId = patch.meeting_id;
  if (Object.prototype.hasOwnProperty.call(patch, 'recipient_uid')) nextPatch.recipientUid = patch.recipient_uid;
  if (Object.prototype.hasOwnProperty.call(patch, 'recipient_phone_e164')) nextPatch.recipientPhoneE164 = patch.recipient_phone_e164;
  if (Object.prototype.hasOwnProperty.call(patch, 'idempotency_key')) nextPatch.idempotencyKey = patch.idempotency_key;
  if (Object.prototype.hasOwnProperty.call(patch, 'status')) nextPatch.status = patch.status;
  if (Object.prototype.hasOwnProperty.call(patch, 'triggered_by')) nextPatch.triggeredBy = patch.triggered_by;
  if (Object.prototype.hasOwnProperty.call(patch, 'triggered_by_uid')) nextPatch.triggeredByUid = patch.triggered_by_uid;
  if (Object.prototype.hasOwnProperty.call(patch, 'provider_message_id')) nextPatch.providerMessageId = patch.provider_message_id;
  if (Object.prototype.hasOwnProperty.call(patch, 'provider_error_code')) nextPatch.providerErrorCode = patch.provider_error_code;
  if (Object.prototype.hasOwnProperty.call(patch, 'provider_error_message')) nextPatch.providerErrorMessage = patch.provider_error_message;
  if (Object.prototype.hasOwnProperty.call(patch, 'provider_raw_response')) nextPatch.providerRawResponse = patch.provider_raw_response;
  if (Object.prototype.hasOwnProperty.call(patch, 'created_at')) nextPatch.createdAt = patch.created_at;
  if (Object.prototype.hasOwnProperty.call(patch, 'sent_at')) nextPatch.sentAt = patch.sent_at;
  if (Object.prototype.hasOwnProperty.call(patch, 'delivered_at')) nextPatch.deliveredAt = patch.delivered_at;
  if (Object.prototype.hasOwnProperty.call(patch, 'read_at')) nextPatch.readAt = patch.read_at;
  if (Object.prototype.hasOwnProperty.call(patch, 'failed_at')) nextPatch.failedAt = patch.failed_at;

  return nextPatch;
}

function createPostgresNotificationsRepository(database) {
  const { db } = database;

  async function list() {
    const rows = await db
      .select()
      .from(notifications)
      .orderBy(desc(notifications.createdAt), desc(notifications.id));

    return rows.map(toDomainNotification);
  }

  async function findById(id) {
    const [row] = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
    return toDomainNotification(row);
  }

  async function findByProviderMessageId(providerMessageId) {
    const [row] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.providerMessageId, providerMessageId))
      .limit(1);

    return toDomainNotification(row);
  }

  async function create(record) {
    const nextRecord = toInsertRecord(record);
    await db.insert(notifications).values(nextRecord);
    return findById(nextRecord.id);
  }

  async function update(id, patch) {
    await db
      .update(notifications)
      .set(toUpdatePatch(patch))
      .where(eq(notifications.id, id));

    return findById(id);
  }

  async function listByMeetingId(meetingId) {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.meetingId, meetingId))
      .orderBy(desc(notifications.createdAt), desc(notifications.id));

    return rows.map(toDomainNotification);
  }

  async function listByRecipientUid(recipientUid) {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUid, recipientUid))
      .orderBy(desc(notifications.createdAt), desc(notifications.id));

    return rows.map(toDomainNotification);
  }

  async function findActiveDuplicateByIdempotencyKey(idempotencyKey, activeStatuses, cutoffIso) {
    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.idempotencyKey, idempotencyKey)));

    return rows
      .map(toDomainNotification)
      .find((notification) => {
        if (!activeStatuses.has(notification.status)) {
          return false;
        }

        return new Date(notification.created_at).getTime() >= new Date(cutoffIso).getTime();
      }) || null;
  }

  return {
    list,
    findById,
    findByProviderMessageId,
    create,
    update,
    listByMeetingId,
    listByRecipientUid,
    findActiveDuplicateByIdempotencyKey,
  };
}

module.exports = {
  createPostgresNotificationsRepository,
};
