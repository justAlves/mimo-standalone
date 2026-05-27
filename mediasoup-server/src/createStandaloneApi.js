const express = require('express');
const { loadEnv } = require('./config/env');
const { createDataStore, createSeedData } = require('./db/client');
const { createPostgresDatabase } = require('./db/postgres');
const { initializePostgresDatabase } = require('./db/bootstrap');
const { createUsersRepository } = require('./repositories/usersRepository');
const { createMeetingsRepository } = require('./repositories/meetingsRepository');
const { createNotificationsRepository } = require('./repositories/notificationsRepository');
const { createWebhookEventsRepository } = require('./repositories/webhookEventsRepository');
const { createPostgresUsersRepository } = require('./repositories/postgresUsersRepository');
const { createPostgresMeetingsRepository } = require('./repositories/postgresMeetingsRepository');
const { createPostgresNotificationsRepository } = require('./repositories/postgresNotificationsRepository');
const { createPostgresWebhookEventsRepository } = require('./repositories/postgresWebhookEventsRepository');
const { createNotificationPreferencesService } = require('./services/notificationPreferencesService');
const { createMeetingRecipientsService } = require('./services/meetingRecipientsService');
const { createIdempotencyService } = require('./services/idempotencyService');
const { createRateLimitService } = require('./services/rateLimitService');
const { createNotificationDispatchService } = require('./services/notificationDispatchService');
const { createNotificationHistoryService } = require('./services/notificationHistoryService');
const { createWebhookVerificationService } = require('./services/webhookVerificationService');
const { createRequireSession } = require('./middleware/requireSession');
const { createRequireRole } = require('./middleware/requireRole');
const { errorHandler } = require('./middleware/errorHandler');
const { createAuth } = require('./config/auth');
const { createAuthSessionRouter } = require('./routes/authSessionRoutes');
const { createNotificationPreferencesRouter } = require('./routes/notificationPreferencesRoutes');
const { createMeetingNotificationRouter } = require('./routes/meetingNotificationRoutes');
const { createNotificationHistoryRouter } = require('./routes/notificationHistoryRoutes');
const { createWhatsAppWebhookRouter } = require('./routes/whatsappWebhookRoutes');
const { createEvolutionWhatsAppProvider } = require('./providers/whatsapp/EvolutionWhatsAppProvider');
const { createClock } = require('./lib/clock');

function normalizeAuthContext(providedAuth) {
  if (!providedAuth) {
    return null;
  }

  if (providedAuth.auth && providedAuth.toNodeHandler && providedAuth.fromNodeHeaders) {
    return providedAuth;
  }

  const { toNodeHandler, fromNodeHeaders } = require('better-auth/node');
  return {
    auth: providedAuth,
    toNodeHandler,
    fromNodeHeaders,
  };
}

async function buildApiContext(options = {}) {
  const env = loadEnv(options.env || {});
  const resolvedFilePath = options.filePath === undefined ? env.dataFilePath : options.filePath;
  const usePostgres = Boolean(env.databaseUrl) && resolvedFilePath !== ':memory:' && !options.store;
  let database = options.database || null;
  let store = options.store || null;

  if (usePostgres && !database) {
    database = createPostgresDatabase(env.databaseUrl);
    await initializePostgresDatabase(database, {
      seedData: options.seedData || createSeedData(),
    });
  }

  if (!usePostgres) {
    store = store || createDataStore({
      filePath: resolvedFilePath === ':memory:' ? null : resolvedFilePath,
      seedData: options.seedData || createSeedData(),
    });
  }

  const usersRepository = options.usersRepository || (
    usePostgres
      ? createPostgresUsersRepository(database)
      : createUsersRepository(store)
  );
  const meetingsRepository = options.meetingsRepository || (
    usePostgres
      ? createPostgresMeetingsRepository(database)
      : createMeetingsRepository(store)
  );
  const notificationsRepository = options.notificationsRepository || (
    usePostgres
      ? createPostgresNotificationsRepository(database)
      : createNotificationsRepository(store)
  );
  const webhookEventsRepository = options.webhookEventsRepository || (
    usePostgres
      ? createPostgresWebhookEventsRepository(database)
      : createWebhookEventsRepository(store)
  );
  const authContext = normalizeAuthContext(options.authContext || options.auth) || createAuth(env, { database });
  const clock = options.clock || createClock();
  const requireSession = createRequireSession({ env, authContext, usersRepository });
  const requireRole = (roles) => createRequireRole(roles);
  const notificationPreferencesService = createNotificationPreferencesService(usersRepository);
  const meetingRecipientsService = createMeetingRecipientsService(meetingsRepository, usersRepository);
  const idempotencyService = createIdempotencyService(notificationsRepository, clock);
  const rateLimitService = createRateLimitService(notificationsRepository, clock);
  const whatsAppProvider = options.whatsAppProvider || createEvolutionWhatsAppProvider({
    baseUrl: env.evolutionApiUrl,
    apiKey: env.evolutionApiKey,
    instance: env.evolutionInstance,
  });
  const notificationDispatchService = createNotificationDispatchService({
    notificationsRepository,
    meetingRecipientsService,
    idempotencyService,
    rateLimitService,
    provider: whatsAppProvider,
    clock,
  });
  const notificationHistoryService = createNotificationHistoryService({
    notificationsRepository,
    meetingRecipientsService,
  });
  const webhookVerificationService = createWebhookVerificationService({
    notificationsRepository,
    webhookEventsRepository,
    secret: env.whatsappWebhookSecret,
    clock,
  });

  return {
    env,
    database,
    store,
    clock,
    usersRepository,
    meetingsRepository,
    notificationsRepository,
    webhookEventsRepository,
    authContext,
    requireSession,
    requireRole,
    whatsAppProvider,
    notificationPreferencesService,
    meetingRecipientsService,
    idempotencyService,
    rateLimitService,
    notificationDispatchService,
    notificationHistoryService,
    webhookVerificationService,
  };
}

async function mountStandaloneApi(app, options = {}) {
  const context = await buildApiContext(options);

  app.all('/api/auth/*', context.authContext.toNodeHandler(context.authContext.auth));
  app.use(createWhatsAppWebhookRouter(context));
  app.use(express.json());
  app.use(createAuthSessionRouter(context));
  app.use(createNotificationPreferencesRouter(context));
  app.use(createMeetingNotificationRouter(context));
  app.use(createNotificationHistoryRouter(context));
  app.use(errorHandler);

  return context;
}

async function createApiApp(options = {}) {
  const app = express();
  const context = await mountStandaloneApi(app, {
    ...options,
    filePath: Object.prototype.hasOwnProperty.call(options, 'filePath') ? options.filePath : null,
  });

  return { app, context };
}

module.exports = {
  buildApiContext,
  mountStandaloneApi,
  createApiApp,
};
