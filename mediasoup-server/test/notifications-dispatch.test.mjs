import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createRuntime } = require('../src/server');
const { createSeedData } = require('../src/db/client');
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

function createRuntimeWithDeps({ seedData, provider, clock } = {}) {
  return createRuntime({
    auth: {
      api: {
        getSession: vi.fn(async () => null),
      },
    },
    mediasoupService: createMediasoupStub(),
    initializeMediasoup: false,
    seedData,
    whatsAppProvider: provider,
    clock: clock || createFixedClock(),
    envOverrides: {
      NODE_ENV: 'test',
      APP_DB_PATH: ':memory:',
      BETTER_AUTH_SECRET: 'test-secret',
      TEST_AUTH_BYPASS: 'true',
      WHATSAPP_WEBHOOK_SECRET: 'test-webhook-secret',
    },
  });
}

describe('meeting whatsapp dispatch', () => {
  let runtime;

  afterEach(async () => {
    if (runtime) {
      await runtime.close();
      runtime = null;
    }
  });

  it('validates recipient_uids as a meeting subset with 422', async () => {
    const provider = { sendText: vi.fn() };
    runtime = createRuntimeWithDeps({ provider });

    const response = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/invite', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: ['usr_not_on_meeting'] },
      expectStatus: 422,
    });

    expect(response.body).toMatchObject({
      detail: 'recipients_not_on_meeting',
    });
    expect(provider.sendText).not.toHaveBeenCalled();
  });

  it('does not treat recipient_uids=[] as a broadcast to all meeting participants', async () => {
    const provider = { sendText: vi.fn() };
    runtime = createRuntimeWithDeps({ provider });

    const response = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/invite', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: [] },
      expectStatus: 200,
    });

    expect(response.body.results).toEqual([]);
    expect(provider.sendText).not.toHaveBeenCalled();
  });

  it('returns queued/skipped results with the contract skip reasons', async () => {
    const seedData = createSeedData();
    seedData.users.push({
      uid: 'usr_collab_2',
      email: 'collab2@mimo.local',
      name: 'Clinical Collaborator 2',
      role: 'collaborator',
      notification_preferences: {
        whatsapp_enabled: true,
        whatsapp_phone_e164: null,
        whatsapp_phone_verified: false,
        whatsapp_events: {
          meeting_invite: true,
          meeting_reminder: true,
          meeting_starting: true,
          meeting_cancelled: true,
        },
        updated_at: null,
      },
    });
    seedData.meetings[0].collaborator_uids.push('usr_collab_2');
    const proctor = seedData.users.find((item) => item.uid === 'usr_proctor_1');
    proctor.notification_preferences.whatsapp_events.meeting_invite = false;

    const provider = {
      sendText: vi.fn(async () => ({
        providerMessageId: 'wamid-001',
        acceptedAt: '2026-05-26T12:34:56.000Z',
        rawResponse: { ok: true },
      })),
    };

    runtime = createRuntimeWithDeps({ seedData, provider });

    const response = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/invite', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: {},
      expectStatus: 200,
    });

    expect(response.body.event_type).toBe('meeting_invite');
    expect(response.body.results).toEqual([
      {
        user_id: 'usr_surgeon_1',
        notification_id: expect.any(String),
        status: 'queued',
      },
      {
        user_id: 'usr_proctor_1',
        notification_id: null,
        status: 'skipped',
        skip_reason: 'event_muted',
      },
      {
        user_id: 'usr_collab_1',
        notification_id: null,
        status: 'skipped',
        skip_reason: 'whatsapp_disabled',
      },
      {
        user_id: 'usr_collab_2',
        notification_id: null,
        status: 'skipped',
        skip_reason: 'no_phone',
      },
    ]);
    expect(provider.sendText).toHaveBeenCalledTimes(1);
  });

  it('suppresses duplicates for 24h, allows force=true, and ignores failed records for idempotency', async () => {
    const provider = {
      sendText: vi.fn(async () => ({
        providerMessageId: `wamid-${provider.sendText.mock.calls.length + 1}`,
        acceptedAt: '2026-05-26T12:34:56.000Z',
        rawResponse: { ok: true },
      })),
    };

    runtime = createRuntimeWithDeps({ provider });

    const first = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/reminder', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: ['usr_surgeon_1'] },
      expectStatus: 200,
    });

    expect(first.body.results[0]).toMatchObject({
      user_id: 'usr_surgeon_1',
      status: 'queued',
    });

    const second = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/reminder', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: ['usr_surgeon_1'] },
      expectStatus: 200,
    });

    expect(second.body.results[0]).toMatchObject({
      user_id: 'usr_surgeon_1',
      status: 'skipped',
      skip_reason: 'duplicate_suppressed',
    });

    const forced = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/reminder', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: ['usr_surgeon_1'], force: true },
      expectStatus: 200,
    });

    expect(forced.body.results[0]).toMatchObject({
      user_id: 'usr_surgeon_1',
      status: 'queued',
    });

    const context = await runtime.getApiContext();
    const firstNotificationId = first.body.results[0].notification_id;
    await context.notificationsRepository.update(firstNotificationId, {
      status: 'failed',
      failed_at: '2026-05-26T12:35:00.000Z',
    });

    const forcedNotificationId = forced.body.results[0].notification_id;
    await context.notificationsRepository.update(forcedNotificationId, {
      status: 'failed',
      failed_at: '2026-05-26T12:35:10.000Z',
    });

    const afterFailed = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/reminder', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: ['usr_surgeon_1'] },
      expectStatus: 200,
    });

    expect(afterFailed.body.results[0]).toMatchObject({
      user_id: 'usr_surgeon_1',
      status: 'queued',
    });
    expect(provider.sendText).toHaveBeenCalledTimes(3);
  });

  it('enforces the 10 messages / 24h rate limit per recipient', async () => {
    const provider = {
      sendText: vi.fn(async () => ({
        providerMessageId: 'wamid-never-called',
        acceptedAt: '2026-05-26T12:34:56.000Z',
        rawResponse: {},
      })),
    };

    runtime = createRuntimeWithDeps({ provider });
    const context = await runtime.getApiContext();

    for (let index = 0; index < 10; index += 1) {
      await context.notificationsRepository.create({
        channel: 'whatsapp',
        event_type: 'meeting_invite',
        meeting_id: 'mtg_abc123',
        recipient_uid: 'usr_surgeon_1',
        recipient_phone_e164: '+5511999990003',
        idempotency_key: `seed:${index}`,
        status: 'queued',
        triggered_by: 'manual',
        triggered_by_uid: 'usr_super_1',
        provider_message_id: `wamid-seed-${index}`,
        provider_error_code: null,
        provider_error_message: null,
        created_at: '2026-05-26T10:00:00.000Z',
        sent_at: null,
        delivered_at: null,
        read_at: null,
        failed_at: null,
      });
    }

    const response = await apiRequest(runtime, 'POST', '/api/v1/meetings/mtg_abc123/notifications/whatsapp/cancelled', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: { recipient_uids: ['usr_surgeon_1'] },
      expectStatus: 200,
    });

    expect(response.body.results[0]).toMatchObject({
      user_id: 'usr_surgeon_1',
      status: 'failed',
      error_code: 'RATE_LIMITED',
    });
    expect(provider.sendText).not.toHaveBeenCalled();
  });
});
