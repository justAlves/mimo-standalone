import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createRuntime } = require('../src/server');
const { createSignature } = require('../src/services/webhookVerificationService');
const { performRequest } = require('./helpers/requestHelper');

async function apiRequest(runtime, method, path, options = {}) {
  await runtime.getApiContext();

  const response = await performRequest(runtime.app, {
    method,
    path,
    headers: options.headers,
    body: options.body,
  });

  if (options.expectStatus) {
    expect(response.status).toBe(options.expectStatus);
  }

  return response;
}

function createMediasoupStub() {
  return {
    rooms: new Map(),
    transports: new Map(),
    producers: new Map(),
    consumers: new Map(),
    getTotalParticipants() {
      return 0;
    },
  };
}

function createFixedClock(nowIso = '2026-05-26T12:34:56.000Z') {
  return {
    now() {
      return new Date(nowIso);
    },
    nowIso() {
      return nowIso;
    },
  };
}

describe('notification history and whatsapp webhook', () => {
  let runtime;
  let provider;

  beforeEach(() => {
    provider = {
      sendText: vi.fn(async ({ to }) => ({
        providerMessageId: to.includes('0003') ? 'wamid-surgeon' : 'wamid-proctor',
        acceptedAt: '2026-05-26T12:34:56.000Z',
        rawResponse: { ok: true },
      })),
    };

    runtime = createRuntime({
      auth: {
        api: {
          getSession: vi.fn(async () => null),
        },
      },
      mediasoupService: createMediasoupStub(),
      initializeMediasoup: false,
      whatsAppProvider: provider,
      clock: createFixedClock(),
      envOverrides: {
        NODE_ENV: 'test',
        APP_DB_PATH: ':memory:',
        BETTER_AUTH_SECRET: 'test-secret',
        TEST_AUTH_BYPASS: 'true',
        WHATSAPP_WEBHOOK_SECRET: 'test-webhook-secret',
      },
    });
  });

  afterEach(async () => {
    await runtime.close();
  });

  it('lets sender roles list all notifications and recipients see only their own', async () => {
    await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/reminder', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: ['usr_surgeon_1', 'usr_proctor_1'], force: true },
      expectStatus: 200,
    });

    const senderView = await apiRequest(runtime, 'GET', '/api/v1/meetings/mtg_abc123/notifications', {
      headers: {
        'x-test-user-uid': 'usr_proctor_1',
      },
      expectStatus: 200,
    });

    expect(senderView.body.items).toHaveLength(2);
    expect(senderView.body.items[0]).not.toHaveProperty('provider_raw_response');

    const recipientView = await apiRequest(runtime, 'GET', '/api/v1/meetings/mtg_abc123/notifications', {
      headers: {
        'x-test-user-uid': 'usr_surgeon_1',
      },
      expectStatus: 200,
    });

    expect(recipientView.body.items).toHaveLength(1);
    expect(recipientView.body.items[0].recipient_uid).toBe('usr_surgeon_1');

    const ownNotificationId = recipientView.body.items[0].id;
    const ownNotification = await apiRequest(runtime, 'GET', `/api/v1/notifications/${ownNotificationId}`, {
      headers: {
        'x-test-user-uid': 'usr_surgeon_1',
      },
      expectStatus: 200,
    });
    expect(ownNotification.body).not.toHaveProperty('provider_raw_response');

    const otherNotificationId = senderView.body.items.find((item) => item.recipient_uid === 'usr_proctor_1').id;
    await apiRequest(runtime, 'GET', `/api/v1/notifications/${otherNotificationId}`, {
      headers: {
        'x-test-user-uid': 'usr_surgeon_1',
      },
      expectStatus: 403,
    });
  });

  it('verifies webhook HMAC, updates delivery timestamps, enriches failed events, and deduplicates repeated events', async () => {
    const dispatch = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/starting', {
      headers: {
        'x-test-user-uid': 'usr_proctor_1',
      },
      body: { recipient_uids: ['usr_surgeon_1'], force: true },
      expectStatus: 200,
    });

    const notificationId = dispatch.body.results[0].notification_id;

    const invalidPayload = JSON.stringify({
      provider_message_id: 'wamid-surgeon',
      status: 'sent',
      timestamp: '2026-05-26T12:35:00.000Z',
    });

    await apiRequest(runtime, 'POST', '/webhooks/whatsapp', {
      headers: {
        'content-type': 'application/json',
        'x-mimo-signature': 'sha256=invalid',
      },
      body: '{',
      expectStatus: 401,
    });

    const deliveredPayload = JSON.stringify({
      provider_message_id: 'wamid-surgeon',
      status: 'delivered',
      timestamp: '2026-05-26T12:36:00.000Z',
    });
    const deliveredSignature = createSignature(Buffer.from(deliveredPayload), 'test-webhook-secret');

    await apiRequest(runtime, 'POST', '/webhooks/whatsapp', {
      headers: {
        'content-type': 'application/json',
        'x-mimo-signature': deliveredSignature,
      },
      body: deliveredPayload,
      expectStatus: 200,
    });

    await apiRequest(runtime, 'POST', '/webhooks/whatsapp', {
      headers: {
        'content-type': 'application/json',
        'x-mimo-signature': deliveredSignature,
      },
      body: deliveredPayload,
      expectStatus: 200,
    });

    const failedPayload = JSON.stringify({
      provider_message_id: 'wamid-surgeon',
      status: 'failed',
      timestamp: '2026-05-26T12:36:30.000Z',
      error: {
        code: 'provider_down',
        message: 'Evolution could not deliver the message',
      },
    });
    const failedSignature = createSignature(Buffer.from(failedPayload), 'test-webhook-secret');

    await apiRequest(runtime, 'POST', '/webhooks/whatsapp', {
      headers: {
        'content-type': 'application/json',
        'x-mimo-signature': failedSignature,
      },
      body: failedPayload,
      expectStatus: 200,
    });

    const readPayload = JSON.stringify({
      provider_message_id: 'wamid-surgeon',
      status: 'read',
      timestamp: '2026-05-26T12:37:00.000Z',
    });
    const readSignature = createSignature(Buffer.from(readPayload), 'test-webhook-secret');

    await apiRequest(runtime, 'POST', '/webhooks/whatsapp', {
      headers: {
        'content-type': 'application/json',
        'x-mimo-signature': readSignature,
      },
      body: readPayload,
      expectStatus: 200,
    });

    const unknownPayload = JSON.stringify({
      provider_message_id: 'wamid-unknown',
      status: 'sent',
      timestamp: '2026-05-26T12:38:00.000Z',
    });
    const unknownSignature = createSignature(Buffer.from(unknownPayload), 'test-webhook-secret');

    await apiRequest(runtime, 'POST', '/webhooks/whatsapp', {
      headers: {
        'content-type': 'application/json',
        'x-mimo-signature': unknownSignature,
      },
      body: unknownPayload,
      expectStatus: 200,
    });

    const context = await runtime.getApiContext();
    const notification = await context.notificationsRepository.findById(notificationId);

    expect(notification).toMatchObject({
      status: 'failed',
      delivered_at: '2026-05-26T12:36:00.000Z',
      failed_at: '2026-05-26T12:36:30.000Z',
      provider_error_code: 'provider_down',
      provider_error_message: 'Evolution could not deliver the message',
    });
    expect(notification.read_at).toBeNull();
    expect(await context.webhookEventsRepository.list()).toHaveLength(4);
  });
});
