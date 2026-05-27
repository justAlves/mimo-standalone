const crypto = require('crypto');
const { eq } = require('drizzle-orm');
const { users } = require('../db/schema');
const { createDefaultNotificationPreferences } = require('../seeds/mockUsers');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createUidFromEmail(email) {
  const localPart = String(email || 'user')
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'user';

  return `usr_${localPart}`;
}

function buildPreferencesFromRow(row) {
  return createDefaultNotificationPreferences({
    whatsapp_enabled: Boolean(row.whatsappEnabled),
    whatsapp_phone_e164: row.whatsappPhoneE164 || null,
    whatsapp_phone_verified: Boolean(row.whatsappPhoneVerified),
    whatsapp_events: row.whatsappEvents || undefined,
  });
}

function toDomainUser(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    name: row.name,
    role: row.role,
    notification_preferences: buildPreferencesFromRow(row),
  };
}

function createPostgresUsersRepository(database) {
  const { db } = database;

  async function list() {
    const rows = await db.select().from(users);
    return rows.map(toDomainUser);
  }

  async function findByUid(uid) {
    const [row] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return toDomainUser(row);
  }

  async function findByEmail(email) {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.email, String(email || '').toLowerCase()))
      .limit(1);

    return toDomainUser(row);
  }

  async function saveUser(nextUser) {
    const existingByUid = nextUser.uid ? await findByUid(nextUser.uid) : null;
    const existingByEmail = nextUser.email ? await findByEmail(nextUser.email) : null;
    const existing = existingByUid || existingByEmail;
    const preferences = nextUser.notification_preferences || createDefaultNotificationPreferences();
    const now = new Date();

    const record = {
      id: nextUser.id || existing?.id || nextUser.uid || `usr_${crypto.randomUUID()}`,
      uid: nextUser.uid || existing?.uid || createUidFromEmail(nextUser.email),
      email: String(nextUser.email || existing?.email || '').toLowerCase(),
      name: nextUser.name || existing?.name || nextUser.email,
      role: nextUser.role || existing?.role || 'collaborator',
      whatsappEnabled: Boolean(preferences.whatsapp_enabled),
      whatsappPhoneE164: preferences.whatsapp_phone_e164 || null,
      whatsappPhoneVerified: Boolean(preferences.whatsapp_phone_verified),
      whatsappEvents: preferences.whatsapp_events || createDefaultNotificationPreferences().whatsapp_events,
      updatedAt: now,
    };

    if (!existing) {
      await db.insert(users).values({
        ...record,
        createdAt: now,
        emailVerified: false,
        image: null,
      });
    } else {
      await db
        .update(users)
        .set(record)
        .where(eq(users.id, existing.id));
    }

    return findByUid(record.uid);
  }

  async function updatePreferences(uid, preferences) {
    const existing = await findByUid(uid);
    if (!existing) {
      return null;
    }

    await db
      .update(users)
      .set({
        whatsappEnabled: Boolean(preferences.whatsapp_enabled),
        whatsappPhoneE164: preferences.whatsapp_phone_e164 || null,
        whatsappPhoneVerified: Boolean(preferences.whatsapp_phone_verified),
        whatsappEvents: preferences.whatsapp_events || createDefaultNotificationPreferences().whatsapp_events,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid));

    return findByUid(uid);
  }

  async function ensureUserFromSession(sessionUser, defaultRole = 'collaborator', roleOverridesByEmail = {}) {
    const normalizedEmail = String(sessionUser.email || '').toLowerCase();
    const existing = await findByEmail(normalizedEmail);
    const overrideRole = roleOverridesByEmail[normalizedEmail] || null;
    const resolvedRole = overrideRole || defaultRole;

    if (existing) {
      if (!overrideRole || existing.role === resolvedRole) {
        return existing;
      }

      return saveUser({
        ...existing,
        role: resolvedRole,
      });
    }

    const nextUser = {
      id: sessionUser.id || createUidFromEmail(normalizedEmail),
      uid: createUidFromEmail(normalizedEmail),
      email: normalizedEmail,
      name: sessionUser.name || normalizedEmail,
      role: resolvedRole,
      notification_preferences: createDefaultNotificationPreferences(),
    };

    return saveUser(nextUser);
  }

  return {
    list,
    findByUid,
    findByEmail,
    saveUser,
    updatePreferences,
    ensureUserFromSession,
  };
}

module.exports = {
  createPostgresUsersRepository,
};
