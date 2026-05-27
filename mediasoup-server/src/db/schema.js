const { sql } = require('drizzle-orm');
const {
  pgTable,
  text,
  boolean,
  timestamp,
  jsonb,
  index,
} = require('drizzle-orm/pg-core');

const DEFAULT_WHATSAPP_EVENTS_SQL = sql`'{"meeting_invite":true,"meeting_reminder":true,"meeting_starting":true,"meeting_cancelled":true}'::jsonb`;
const EMPTY_JSON_ARRAY_SQL = sql`'[]'::jsonb`;

const authUsers = pgTable('auth_users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

const users = pgTable('users', {
  id: text('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  role: text('role').default('collaborator').notNull(),
  whatsappEnabled: boolean('whatsapp_enabled').default(false).notNull(),
  whatsappPhoneE164: text('whatsapp_phone_e164'),
  whatsappPhoneVerified: boolean('whatsapp_phone_verified').default(false).notNull(),
  whatsappEvents: jsonb('whatsapp_events').default(DEFAULT_WHATSAPP_EVENTS_SQL).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

const sessions = pgTable('auth_sessions', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
}, (table) => ({
  userIdIdx: index('sessions_user_id_idx').on(table.userId),
}));

const accounts = pgTable('auth_accounts', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  userIdIdx: index('accounts_user_id_idx').on(table.userId),
}));

const verifications = pgTable('auth_verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  identifierIdx: index('verifications_identifier_idx').on(table.identifier),
}));

const meetings = pgTable('meetings', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  status: text('status').notNull(),
  scheduledAt: text('scheduled_at'),
  updatedAt: text('updated_at').notNull(),
  startedAt: text('started_at'),
  surgeonUid: text('surgeon_uid').notNull(),
  proctorUids: jsonb('proctor_uids').default(EMPTY_JSON_ARRAY_SQL).notNull(),
  collaboratorUids: jsonb('collaborator_uids').default(EMPTY_JSON_ARRAY_SQL).notNull(),
  hospitalUid: text('hospital_uid'),
  attendantUid: text('attendant_uid'),
});

const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  channel: text('channel').notNull(),
  eventType: text('event_type').notNull(),
  meetingId: text('meeting_id').notNull(),
  recipientUid: text('recipient_uid').notNull(),
  recipientPhoneE164: text('recipient_phone_e164').notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  status: text('status').notNull(),
  triggeredBy: text('triggered_by').notNull(),
  triggeredByUid: text('triggered_by_uid'),
  providerMessageId: text('provider_message_id'),
  providerErrorCode: text('provider_error_code'),
  providerErrorMessage: text('provider_error_message'),
  providerRawResponse: jsonb('provider_raw_response'),
  createdAt: text('created_at').notNull(),
  sentAt: text('sent_at'),
  deliveredAt: text('delivered_at'),
  readAt: text('read_at'),
  failedAt: text('failed_at'),
}, (table) => ({
  meetingIdIdx: index('notifications_meeting_id_idx').on(table.meetingId),
  recipientUidIdx: index('notifications_recipient_uid_idx').on(table.recipientUid),
  providerMessageIdIdx: index('notifications_provider_message_id_idx').on(table.providerMessageId),
  idempotencyKeyIdx: index('notifications_idempotency_key_idx').on(table.idempotencyKey),
}));

const webhookEvents = pgTable('webhook_events', {
  id: text('id').primaryKey(),
  providerMessageId: text('provider_message_id'),
  status: text('status'),
  receivedAt: text('received_at').notNull(),
  payload: jsonb('payload').notNull(),
}, (table) => ({
  providerMessageStatusIdx: index('webhook_events_provider_message_status_idx').on(
    table.providerMessageId,
    table.status
  ),
}));

module.exports = {
  authUsers,
  users,
  sessions,
  accounts,
  verifications,
  meetings,
  notifications,
  webhookEvents,
};
