const { WhatsAppProvider, createProviderError } = require('./WhatsAppProvider');

function trimTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}

function normalizePhoneNumber(phoneE164) {
  return String(phoneE164 || '').replace(/\D/g, '');
}

async function defaultTransport(request) {
  if (typeof fetch !== 'function') {
    throw new Error('Global fetch is not available in this Node runtime');
  }

  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: JSON.stringify(request.body),
  });

  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch (error) {
      json = null;
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    body: json,
    text,
  };
}

class EvolutionWhatsAppProvider extends WhatsAppProvider {
  constructor(options = {}) {
    super();
    this.baseUrl = trimTrailingSlash(options.baseUrl);
    this.apiKey = options.apiKey || '';
    this.instance = options.instance || null;
    this.transport = options.transport || defaultTransport;
  }

  async sendText(input) {
    if (!this.baseUrl) {
      throw createProviderError('PROVIDER_UNAVAILABLE', 'Evolution provider base URL is not configured');
    }

    if (!this.apiKey) {
      throw createProviderError('PROVIDER_UNAVAILABLE', 'Evolution provider API key is not configured');
    }

    const response = await this.transport({
      method: 'POST',
      url: `${this.baseUrl}/send/text`,
      headers: {
        'content-type': 'application/json',
        apikey: this.apiKey,
      },
      body: {
        number: normalizePhoneNumber(input.to),
        text: input.text,
        delay: input.delay,
      },
    }).catch((error) => {
      throw createProviderError('PROVIDER_UNAVAILABLE', error.message, { cause: error });
    });

    const providerMessageId =
      response.body?.data?.Info?.ID ||
      response.body?.data?.id ||
      response.body?.id ||
      null;
    const acceptedAt =
      response.body?.data?.Info?.Timestamp ||
      response.body?.timestamp ||
      null;

    if (!response.ok) {
      const message = response.body?.message || response.text || `Evolution provider returned HTTP ${response.status}`;
      throw createProviderError(
        response.status >= 500 ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_REJECTED',
        message,
        {
          status: response.status,
          rawResponse: response.body || response.text || null,
        }
      );
    }

    if (!providerMessageId) {
      throw createProviderError('PROVIDER_UNAVAILABLE', 'Evolution provider response did not contain a message id', {
        rawResponse: response.body || response.text || null,
      });
    }

    return {
      providerMessageId,
      acceptedAt,
      rawResponse: response.body || response.text || null,
    };
  }
}

function createEvolutionWhatsAppProvider(options = {}) {
  return new EvolutionWhatsAppProvider(options);
}

module.exports = {
  EvolutionWhatsAppProvider,
  createEvolutionWhatsAppProvider,
};
