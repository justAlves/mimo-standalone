const crypto = require('crypto');
const { and, eq } = require('drizzle-orm');
const { webhookEvents } = require('../db/schema');

function createId() {
  if (typeof crypto.randomUUID === 'function') {
    return `whk_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }

  return `whk_${crypto.randomBytes(6).toString('hex')}`;
}

function toDomainWebhookEvent(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    provider_message_id: row.providerMessageId || null,
    status: row.status || null,
    received_at: row.receivedAt,
    payload: row.payload,
  };
}

function createPostgresWebhookEventsRepository(database) {
  const { db } = database;

  async function list() {
    const rows = await db.select().from(webhookEvents);
    return rows.map(toDomainWebhookEvent);
  }

  async function findByProviderMessageIdAndStatus(providerMessageId, status) {
    const [row] = await db
      .select()
      .from(webhookEvents)
      .where(and(
        eq(webhookEvents.providerMessageId, providerMessageId),
        eq(webhookEvents.status, status)
      ))
      .limit(1);

    return toDomainWebhookEvent(row);
  }

  async function create(event) {
    const nextEvent = {
      id: event.id || createId(),
      providerMessageId: event.provider_message_id || null,
      status: event.status || null,
      receivedAt: event.received_at,
      payload: event.payload,
    };

    await db.insert(webhookEvents).values(nextEvent);
    return toDomainWebhookEvent(nextEvent);
  }

  return {
    list,
    findByProviderMessageIdAndStatus,
    create,
  };
}

module.exports = {
  createPostgresWebhookEventsRepository,
};
