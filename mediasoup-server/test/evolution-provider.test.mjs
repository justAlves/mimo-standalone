import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createEvolutionWhatsAppProvider } = require('../src/providers/whatsapp/EvolutionWhatsAppProvider');

describe('EvolutionWhatsAppProvider', () => {
  it('normalizes a successful send response from Evolution GO', async () => {
    const transport = vi.fn(async (request) => ({
      ok: true,
      status: 200,
      body: {
        message: 'success',
        data: {
          Info: {
            ID: '3EB0C5A277F7F9B6C599',
            Timestamp: '2025-01-15T10:30:00Z',
          },
        },
      },
      text: '',
    }));

    const provider = createEvolutionWhatsAppProvider({
      baseUrl: 'http://localhost:4000/',
      apiKey: 'instance-token-123',
      transport,
    });

    const result = await provider.sendText({
      to: '+55 11 99999-9999',
      text: 'Ola',
    });

    expect(transport).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      url: 'http://localhost:4000/send/text',
      headers: expect.objectContaining({
        apikey: 'instance-token-123',
      }),
      body: expect.objectContaining({
        number: '5511999999999',
        text: 'Ola',
      }),
    }));
    expect(result).toEqual({
      providerMessageId: '3EB0C5A277F7F9B6C599',
      acceptedAt: '2025-01-15T10:30:00Z',
      rawResponse: {
        message: 'success',
        data: {
          Info: {
            ID: '3EB0C5A277F7F9B6C599',
            Timestamp: '2025-01-15T10:30:00Z',
          },
        },
      },
    });
  });

  it('maps 4xx responses to PROVIDER_REJECTED', async () => {
    const provider = createEvolutionWhatsAppProvider({
      baseUrl: 'http://localhost:4000',
      apiKey: 'instance-token-123',
      transport: vi.fn(async () => ({
        ok: false,
        status: 422,
        body: { message: 'invalid recipient' },
        text: '{"message":"invalid recipient"}',
      })),
    });

    await expect(provider.sendText({
      to: '+5511999999999',
      text: 'Ola',
    })).rejects.toMatchObject({
      code: 'PROVIDER_REJECTED',
      message: 'invalid recipient',
      status: 422,
    });
  });

  it('maps transport failures and 5xx responses to PROVIDER_UNAVAILABLE', async () => {
    const failingProvider = createEvolutionWhatsAppProvider({
      baseUrl: 'http://localhost:4000',
      apiKey: 'instance-token-123',
      transport: vi.fn(async () => ({
        ok: false,
        status: 503,
        body: { message: 'temporarily down' },
        text: '{"message":"temporarily down"}',
      })),
    });

    await expect(failingProvider.sendText({
      to: '+5511999999999',
      text: 'Ola',
    })).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
      message: 'temporarily down',
      status: 503,
    });

    const networkProvider = createEvolutionWhatsAppProvider({
      baseUrl: 'http://localhost:4000',
      apiKey: 'instance-token-123',
      transport: vi.fn(async () => {
        throw new Error('socket hang up');
      }),
    });

    await expect(networkProvider.sendText({
      to: '+5511999999999',
      text: 'Ola',
    })).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
      message: 'socket hang up',
    });
  });
});
