import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createRuntime } = require('../src/server');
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

describe('backend session and notification preferences', () => {
  let runtime;
  let auth;

  beforeEach(() => {
    auth = {
      api: {
        getSession: vi.fn(async () => null),
      },
    };

    runtime = createRuntime({
      auth,
      mediasoupService: createMediasoupStub(),
      initializeMediasoup: false,
      envOverrides: {
        NODE_ENV: 'test',
        APP_DB_PATH: ':memory:',
        BETTER_AUTH_SECRET: 'test-secret',
        TEST_AUTH_BYPASS: 'true',
      },
    });
  });

  afterEach(async () => {
    await runtime.close();
  });

  it('returns an anonymous session when no auth context is present', async () => {
    const response = await apiRequest(runtime, 'GET', '/api/v1/session', { expectStatus: 200 });

    expect(response.body).toMatchObject({
      authenticated: false,
      session: null,
      user: null,
      auth: {
        googleConfigured: false,
      },
    });
    expect(auth.api.getSession).toHaveBeenCalledTimes(1);
  });

  it('returns a local session mapped from the auth provider session', async () => {
    auth.api.getSession.mockResolvedValueOnce({
      session: {
        id: 'sess_google_1',
        expiresAt: '2026-06-01T00:00:00.000Z',
        token: 'token_123',
      },
      user: {
        id: 'google_user_1',
        email: 'surgeon@mimo.local',
        name: 'Dr Surgeon',
      },
    });

    const response = await apiRequest(runtime, 'GET', '/api/v1/session', { expectStatus: 200 });

    expect(response.body.authenticated).toBe(true);
    expect(response.body.session).toMatchObject({
      id: 'sess_google_1',
      expiresAt: '2026-06-01T00:00:00.000Z',
    });
    expect(response.body.session).not.toHaveProperty('token');
    expect(response.body.user).toMatchObject({
      uid: 'usr_surgeon_1',
      email: 'surgeon@mimo.local',
      role: 'surgeon',
    });
  });

  it('rejects protected preference routes without a session', async () => {
    await apiRequest(runtime, 'GET', '/api/v1/users/me/notification-preferences', { expectStatus: 401 });
  });

  it('allows bypassed test sessions to fetch and update own preferences', async () => {
    const fetchResponse = await apiRequest(runtime, 'GET', '/api/v1/users/me/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_proctor_1',
      },
      expectStatus: 200,
    });

    expect(fetchResponse.body).toMatchObject({
      whatsapp_enabled: true,
      whatsapp_phone_e164: '+5511999990002',
      whatsapp_events: {
        meeting_invite: true,
      },
    });
    expect(auth.api.getSession).not.toHaveBeenCalled();

    const updateResponse = await apiRequest(runtime, 'PUT', '/api/v1/users/me/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_proctor_1',
      },
      body: {
        whatsapp_enabled: true,
        whatsapp_phone_e164: '+5511999995555',
        whatsapp_events: {
          meeting_reminder: false,
        },
      },
      expectStatus: 200,
    });

    expect(updateResponse.body).toMatchObject({
      whatsapp_enabled: true,
      whatsapp_phone_e164: '+5511999995555',
      whatsapp_phone_verified: false,
      whatsapp_events: {
        meeting_invite: true,
        meeting_reminder: false,
        meeting_starting: true,
        meeting_cancelled: true,
      },
    });
  });

  it('blocks non-superusers from reading another user preferences', async () => {
    await apiRequest(runtime, 'GET', '/api/v1/users/usr_surgeon_1/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_proctor_1',
      },
      expectStatus: 403,
    });
  });

  it('allows superusers to read another user preferences', async () => {
    const response = await apiRequest(runtime, 'GET', '/api/v1/users/usr_surgeon_1/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      expectStatus: 200,
    });

    expect(response.body).toMatchObject({
      whatsapp_enabled: true,
      whatsapp_phone_e164: '+5511999990003',
    });
  });

  it('does not allow clients to self-verify whatsapp phone numbers', async () => {
    const response = await apiRequest(runtime, 'PUT', '/api/v1/users/me/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_proctor_1',
      },
      body: {
        whatsapp_phone_verified: true,
      },
      expectStatus: 200,
    });

    expect(response.body).toMatchObject({
      whatsapp_phone_e164: '+5511999990002',
      whatsapp_phone_verified: false,
    });
  });

  it('resets whatsapp_phone_verified when the phone number changes', async () => {
    await apiRequest(runtime, 'PUT', '/api/v1/users/usr_proctor_1/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: {
        whatsapp_phone_verified: true,
      },
      expectStatus: 200,
    });

    const response = await apiRequest(runtime, 'PUT', '/api/v1/users/usr_proctor_1/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_super_1',
      },
      body: {
        whatsapp_phone_e164: '+5511999997777',
      },
      expectStatus: 200,
    });

    expect(response.body).toMatchObject({
      whatsapp_phone_e164: '+5511999997777',
      whatsapp_phone_verified: false,
    });
  });

  it('validates invalid notification preference updates', async () => {
    const response = await apiRequest(runtime, 'PUT', '/api/v1/users/me/notification-preferences', {
      headers: {
        'x-test-user-uid': 'usr_proctor_1',
      },
      body: {
        whatsapp_enabled: true,
        whatsapp_phone_e164: '119999',
      },
      expectStatus: 400,
    });

    expect(response.body).toMatchObject({
      detail: 'invalid_request',
      message: 'whatsapp_phone_e164 must be a valid E.164 number',
    });
  });
});
