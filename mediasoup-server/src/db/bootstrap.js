const { sql } = require('drizzle-orm');
const { count, eq } = require('drizzle-orm');
const { createSeedData } = require('./client');
const schema = require('./schema');
const { createDefaultNotificationPreferences } = require('../seeds/mockUsers');

function toUserInsert(user) {
  const preferences = user.notification_preferences || createDefaultNotificationPreferences();

  return {
    id: user.id || user.uid,
    uid: user.uid,
    email: user.email,
    name: user.name,
    role: user.role || 'collaborator',
    whatsappEnabled: Boolean(preferences.whatsapp_enabled),
    whatsappPhoneE164: preferences.whatsapp_phone_e164 || null,
    whatsappPhoneVerified: Boolean(preferences.whatsapp_phone_verified),
    whatsappEvents: preferences.whatsapp_events || createDefaultNotificationPreferences().whatsapp_events,
  };
}

function toMeetingInsert(meeting) {
  return {
    id: meeting.id,
    title: meeting.title,
    status: meeting.status,
    scheduledAt: meeting.scheduled_at || null,
    updatedAt: meeting.updated_at,
    startedAt: meeting.started_at || null,
    surgeonUid: meeting.surgeon_uid,
    proctorUids: meeting.proctor_uids || [],
    collaboratorUids: meeting.collaborator_uids || [],
    hospitalUid: meeting.hospital_uid || null,
    attendantUid: meeting.attendant_uid || null,
  };
}

async function ensureTables(db) {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS auth_users (
      id text PRIMARY KEY,
      name text NOT NULL,
      email text NOT NULL UNIQUE,
      email_verified boolean NOT NULL DEFAULT false,
      image text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      uid text NOT NULL UNIQUE,
      name text NOT NULL,
      email text NOT NULL UNIQUE,
      email_verified boolean NOT NULL DEFAULT false,
      image text,
      role text NOT NULL DEFAULT 'collaborator',
      whatsapp_enabled boolean NOT NULL DEFAULT false,
      whatsapp_phone_e164 text,
      whatsapp_phone_verified boolean NOT NULL DEFAULT false,
      whatsapp_events jsonb NOT NULL DEFAULT '{"meeting_invite":true,"meeting_reminder":true,"meeting_starting":true,"meeting_cancelled":true}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id text PRIMARY KEY,
      expires_at timestamptz NOT NULL,
      token text NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      ip_address text,
      user_agent text,
      user_id text NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON auth_sessions(user_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS auth_accounts (
      id text PRIMARY KEY,
      account_id text NOT NULL,
      provider_id text NOT NULL,
      user_id text NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
      access_token text,
      refresh_token text,
      id_token text,
      access_token_expires_at timestamptz,
      refresh_token_expires_at timestamptz,
      scope text,
      password text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS accounts_user_id_idx ON auth_accounts(user_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS auth_verifications (
      id text PRIMARY KEY,
      identifier text NOT NULL,
      value text NOT NULL,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS verifications_identifier_idx ON auth_verifications(identifier)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS meetings (
      id text PRIMARY KEY,
      title text NOT NULL,
      status text NOT NULL,
      scheduled_at text,
      updated_at text NOT NULL,
      started_at text,
      surgeon_uid text NOT NULL,
      proctor_uids jsonb NOT NULL DEFAULT '[]'::jsonb,
      collaborator_uids jsonb NOT NULL DEFAULT '[]'::jsonb,
      hospital_uid text,
      attendant_uid text
    )
  `);
  await db.execute(sql`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS scheduled_at text`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS notifications (
      id text PRIMARY KEY,
      channel text NOT NULL,
      event_type text NOT NULL,
      meeting_id text NOT NULL,
      recipient_uid text NOT NULL,
      recipient_phone_e164 text NOT NULL,
      idempotency_key text NOT NULL,
      status text NOT NULL,
      triggered_by text NOT NULL,
      triggered_by_uid text,
      provider_message_id text,
      provider_error_code text,
      provider_error_message text,
      provider_raw_response jsonb,
      created_at text NOT NULL,
      sent_at text,
      delivered_at text,
      read_at text,
      failed_at text
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS notifications_meeting_id_idx ON notifications(meeting_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS notifications_recipient_uid_idx ON notifications(recipient_uid)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS notifications_provider_message_id_idx ON notifications(provider_message_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS notifications_idempotency_key_idx ON notifications(idempotency_key)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS webhook_events (
      id text PRIMARY KEY,
      provider_message_id text,
      status text,
      received_at text NOT NULL,
      payload jsonb NOT NULL
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS webhook_events_provider_message_status_idx ON webhook_events(provider_message_id, status)`);
}

async function seedDatabase(db, seedData = createSeedData()) {
  const [{ value: userCount }] = await db.select({ value: count() }).from(schema.users);
  if (Number(userCount) === 0 && seedData.users.length > 0) {
    await db.insert(schema.users).values(seedData.users.map(toUserInsert));
  }

  const [{ value: meetingCount }] = await db.select({ value: count() }).from(schema.meetings);
  if (Number(meetingCount) === 0 && seedData.meetings.length > 0) {
    await db.insert(schema.meetings).values(seedData.meetings.map(toMeetingInsert));
  }

  for (const user of seedData.users) {
    await db
      .update(schema.users)
      .set({
        role: user.role || 'collaborator',
        uid: user.uid,
        whatsappEnabled: Boolean(user.notification_preferences?.whatsapp_enabled),
        whatsappPhoneE164: user.notification_preferences?.whatsapp_phone_e164 || null,
        whatsappPhoneVerified: Boolean(user.notification_preferences?.whatsapp_phone_verified),
        whatsappEvents: user.notification_preferences?.whatsapp_events || createDefaultNotificationPreferences().whatsapp_events,
      })
      .where(eq(schema.users.email, user.email));
  }

  for (const meeting of seedData.meetings) {
    await db
      .update(schema.meetings)
      .set({
        title: meeting.title,
        status: meeting.status,
        scheduledAt: meeting.scheduled_at || null,
        updatedAt: meeting.updated_at,
        startedAt: meeting.started_at || null,
        surgeonUid: meeting.surgeon_uid,
        proctorUids: meeting.proctor_uids || [],
        collaboratorUids: meeting.collaborator_uids || [],
        hospitalUid: meeting.hospital_uid || null,
        attendantUid: meeting.attendant_uid || null,
      })
      .where(eq(schema.meetings.id, meeting.id));
  }
}

async function initializePostgresDatabase(database, options = {}) {
  await ensureTables(database.db);
  await seedDatabase(database.db, options.seedData || createSeedData());
  return database;
}

module.exports = {
  initializePostgresDatabase,
};
