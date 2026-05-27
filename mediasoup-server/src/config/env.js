const path = require('path');

function parseOrigins(raw) {
  return String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseRoleOverrides(raw) {
  return String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .reduce((acc, item) => {
      const [email, role] = item.split(':').map((part) => part.trim());
      if (email && role) {
        acc[email.toLowerCase()] = role;
      }
      return acc;
    }, {});
}

function loadEnv(overrides = {}) {
  const port = Number(overrides.PORT || process.env.PORT || 3001);
  const frontendUrl = overrides.FRONTEND_URL || process.env.FRONTEND_URL || 'http://localhost:3000';
  const corsOrigins = parseOrigins(overrides.CORS_ORIGIN || process.env.CORS_ORIGIN || frontendUrl);

  return {
    nodeEnv: overrides.NODE_ENV || process.env.NODE_ENV || 'development',
    port,
    frontendUrl,
    corsOrigins,
    trustedOrigins: Array.from(new Set([frontendUrl, ...corsOrigins])),
    betterAuthUrl:
      overrides.BETTER_AUTH_URL ||
      process.env.BETTER_AUTH_URL ||
      `http://localhost:${port}`,
    betterAuthSecret:
      overrides.BETTER_AUTH_SECRET ||
      process.env.BETTER_AUTH_SECRET ||
      'mimo-standalone-dev-secret',
    googleClientId:
      overrides.GOOGLE_CLIENT_ID ||
      process.env.GOOGLE_CLIENT_ID ||
      '',
    googleClientSecret:
      overrides.GOOGLE_CLIENT_SECRET ||
      process.env.GOOGLE_CLIENT_SECRET ||
      '',
    googleAuthConfigured: Boolean(
      (overrides.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID) &&
      (overrides.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET)
    ),
    dataFilePath:
      overrides.APP_DB_PATH ||
      process.env.APP_DB_PATH ||
      overrides.MIMO_DATA_FILE ||
      process.env.MIMO_DATA_FILE ||
      path.join(__dirname, '..', '..', 'data', 'local-store.json'),
    databaseUrl:
      overrides.DATABASE_URL ||
      process.env.DATABASE_URL ||
      '',
    defaultUserRole:
      overrides.DEFAULT_USER_ROLE ||
      process.env.DEFAULT_USER_ROLE ||
      'collaborator',
    roleOverridesByEmail: parseRoleOverrides(
      overrides.ROLE_OVERRIDES_BY_EMAIL ||
      process.env.ROLE_OVERRIDES_BY_EMAIL ||
      ''
    ),
    allowTestAuthHeaders:
      overrides.TEST_AUTH_BYPASS === 'true' ||
      overrides.TEST_AUTH_BYPASS === true ||
      overrides.ALLOW_TEST_AUTH_HEADERS === 'true' ||
      overrides.ALLOW_TEST_AUTH_HEADERS === true ||
      process.env.TEST_AUTH_BYPASS === 'true' ||
      process.env.ALLOW_TEST_AUTH_HEADERS === 'true' ||
      process.env.NODE_ENV === 'test',
    allowTestSessionBypass:
      overrides.TEST_AUTH_BYPASS === 'true' ||
      overrides.TEST_AUTH_BYPASS === true ||
      overrides.ALLOW_TEST_AUTH_HEADERS === 'true' ||
      overrides.ALLOW_TEST_AUTH_HEADERS === true ||
      process.env.TEST_AUTH_BYPASS === 'true' ||
      process.env.ALLOW_TEST_AUTH_HEADERS === 'true' ||
      process.env.NODE_ENV === 'test',
    evolutionApiUrl:
      overrides.EVOLUTION_API_URL || process.env.EVOLUTION_API_URL || 'http://localhost:8080',
    evolutionApiKey:
      overrides.EVOLUTION_API_KEY || process.env.EVOLUTION_API_KEY || '',
    evolutionInstance:
      overrides.EVOLUTION_INSTANCE || process.env.EVOLUTION_INSTANCE || 'default',
    whatsappWebhookSecret:
      overrides.WHATSAPP_WEBHOOK_SECRET || process.env.WHATSAPP_WEBHOOK_SECRET || 'dev-webhook-secret',
  };
}

module.exports = {
  loadEnv,
};
