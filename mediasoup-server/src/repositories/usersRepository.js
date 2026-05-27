const { createDefaultNotificationPreferences } = require('../seeds/mockUsers');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createUsersRepository(store) {
  function list() {
    return clone(store.read().users);
  }

  function findByUid(uid) {
    return list().find((user) => user.uid === uid) || null;
  }

  function findByEmail(email) {
    return list().find((user) => user.email.toLowerCase() === String(email || '').toLowerCase()) || null;
  }

  function saveUser(nextUser) {
    const state = store.update((draft) => {
      const index = draft.users.findIndex((user) => user.uid === nextUser.uid);
      if (index >= 0) {
        draft.users[index] = nextUser;
      } else {
        draft.users.push(nextUser);
      }
      return draft;
    });

    return clone(state.users.find((user) => user.uid === nextUser.uid));
  }

  function updatePreferences(uid, preferences) {
    const user = findByUid(uid);
    if (!user) {
      return null;
    }

    return saveUser({
      ...user,
      notification_preferences: clone(preferences),
    });
  }

  function createUidFromEmail(email) {
    const localPart = String(email || 'user')
      .split('@')[0]
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'user';

    return `usr_${localPart}`;
  }

  function ensureUserFromSession(sessionUser, defaultRole = 'collaborator', roleOverridesByEmail = {}) {
    const existing = findByEmail(sessionUser.email);
    const overrideRole = roleOverridesByEmail[String(sessionUser.email || '').toLowerCase()] || null;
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
      uid: createUidFromEmail(sessionUser.email),
      email: sessionUser.email,
      name: sessionUser.name || sessionUser.email,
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
  createUsersRepository,
};
