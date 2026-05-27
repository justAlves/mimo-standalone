const { betterAuth } = require('better-auth');
const { toNodeHandler, fromNodeHeaders } = require('better-auth/node');
const { drizzleAdapter } = require('@better-auth/drizzle-adapter');
const schema = require('../db/schema');

function createAuth(env, options = {}) {
  const config = {
    secret: env.betterAuthSecret,
    baseURL: env.betterAuthUrl,
    basePath: '/api/auth',
    trustedOrigins: env.trustedOrigins,
    socialProviders: env.googleAuthConfigured ? {
      google: {
        clientId: env.googleClientId,
        clientSecret: env.googleClientSecret,
      },
    } : {},
  };

  if (options.database?.db) {
    config.database = drizzleAdapter(options.database.db, {
      provider: 'pg',
      schema: {
        ...schema,
        user: schema.authUsers,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
      },
    });
  }

  const auth = betterAuth(config);

  return {
    auth,
    toNodeHandler,
    fromNodeHeaders,
  };
}

module.exports = {
  createAuth,
};
