const crypto = require('crypto');

const STATUS_TIMESTAMP_FIELD = Object.freeze({
  sent: 'sent_at',
  delivered: 'delivered_at',
  read: 'read_at',
  failed: 'failed_at',
});

const STATUS_ORDER = Object.freeze({
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
});

function createSignature(rawBody, secret) {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

function normalizeStatus(rawStatus) {
  const value = String(rawStatus || '').trim().toLowerCase();
  if (!value) {
    return null;
  }

  if (['sent', 'delivered', 'read', 'failed'].includes(value)) {
    return value;
  }

  return null;
}

function normalizeWebhookPayload(body) {
  const providerMessageId =
    body?.provider_message_id ||
    body?.providerMessageId ||
    body?.data?.key?.id ||
    null;

  const providerError =
    body?.provider_error ||
    body?.providerError ||
    body?.error ||
    body?.data?.error ||
    null;

  return {
    provider_message_id: providerMessageId,
    status: normalizeStatus(body?.status || body?.data?.status || body?.event_status || body?.event),
    timestamp: body?.timestamp || body?.data?.timestamp || null,
    provider_error_code: providerError?.code || providerError?.errorCode || null,
    provider_error_message: providerError?.message || providerError?.errorMessage || null,
    raw_payload: body,
  };
}

function signaturesEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createWebhookVerificationService(deps) {
  const {
    notificationsRepository,
    webhookEventsRepository,
    secret,
    clock,
  } = deps;

  function verifySignature(rawBody, signatureHeader) {
    const expected = createSignature(rawBody, secret);
    return signaturesEqual(expected, signatureHeader);
  }

  function verifySignatureOrThrow(rawBody, signatureHeader) {
    if (verifySignature(rawBody, signatureHeader)) {
      return true;
    }

    const error = new Error('Invalid webhook signature');
    error.status = 401;
    error.detail = 'invalid_signature';
    throw error;
  }

  async function applyNotificationStatus(notification, status, timestamp, providerError) {
    const nextTimestamp = timestamp || clock.nowIso();
    const patch = {
      status,
    };

    const timestampField = STATUS_TIMESTAMP_FIELD[status];
    if (timestampField) {
      patch[timestampField] = nextTimestamp;
    }

    if (status === 'failed') {
      if (providerError?.code) {
        patch.provider_error_code = providerError.code;
      }
      if (providerError?.message) {
        patch.provider_error_message = providerError.message;
      }
      return notificationsRepository.update(notification.id, patch);
    }

    if (notification.status === 'failed') {
      return notification;
    }

    if ((STATUS_ORDER[status] || 0) < (STATUS_ORDER[notification.status] || 0)) {
      return notification;
    }

    return notificationsRepository.update(notification.id, patch);
  }

  async function processWebhook(body, rawBody, signatureHeader, options = {}) {
    if (!options.signatureAlreadyVerified) {
      verifySignatureOrThrow(rawBody, signatureHeader);
    }

    const normalized = normalizeWebhookPayload(body);

    if (
      normalized.provider_message_id &&
      normalized.status &&
      await webhookEventsRepository.findByProviderMessageIdAndStatus(normalized.provider_message_id, normalized.status)
    ) {
      return {
        ok: true,
        duplicate: true,
        matched: Boolean(await notificationsRepository.findByProviderMessageId(normalized.provider_message_id)),
      };
    }

    await webhookEventsRepository.create({
      provider_message_id: normalized.provider_message_id,
      status: normalized.status,
      received_at: clock.nowIso(),
      payload: normalized.raw_payload,
    });

    if (!normalized.provider_message_id || !normalized.status) {
      return { ok: true, duplicate: false, matched: false };
    }

    const notification = await notificationsRepository.findByProviderMessageId(normalized.provider_message_id);
    if (!notification) {
      return { ok: true, duplicate: false, matched: false };
    }

    await applyNotificationStatus(
      notification,
      normalized.status,
      normalized.timestamp,
      {
        code: normalized.provider_error_code,
        message: normalized.provider_error_message,
      }
    );
    return { ok: true, duplicate: false, matched: true };
  }

  return {
    createSignature,
    normalizeWebhookPayload,
    processWebhook,
    verifySignature,
    verifySignatureOrThrow,
  };
}

module.exports = {
  createWebhookVerificationService,
  createSignature,
  normalizeWebhookPayload,
};
