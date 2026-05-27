const { z } = require('zod');
const { createDefaultNotificationPreferences, DEFAULT_WHATSAPP_EVENTS } = require('../seeds/mockUsers');
const { isValidE164 } = require('../lib/e164');
const { createHttpError } = require('../lib/httpErrors');

const eventPreferencesSchema = z
  .object({
    meeting_invite: z.boolean().optional(),
    meeting_reminder: z.boolean().optional(),
    meeting_starting: z.boolean().optional(),
    meeting_cancelled: z.boolean().optional(),
  })
  .optional();

const updatePreferencesSchema = z.object({
  whatsapp_enabled: z.boolean().optional(),
  whatsapp_phone_e164: z.string().nullable().optional(),
  whatsapp_events: eventPreferencesSchema,
});

function mergePreferences(currentPreferences, input) {
  return {
    ...createDefaultNotificationPreferences(),
    ...currentPreferences,
    ...input,
    whatsapp_events: {
      ...DEFAULT_WHATSAPP_EVENTS,
      ...(currentPreferences?.whatsapp_events || {}),
      ...(input.whatsapp_events || {}),
    },
  };
}

function createNotificationPreferencesService(usersRepository) {
  async function getPreferences(uid) {
    const user = await usersRepository.findByUid(uid);
    if (!user) {
      throw createHttpError(404, 'user_not_found', 'User not found');
    }

    return user.notification_preferences || createDefaultNotificationPreferences();
  }

  async function updatePreferences(uid, rawInput) {
    const user = await usersRepository.findByUid(uid);
    if (!user) {
      throw createHttpError(404, 'user_not_found', 'User not found');
    }

    const parsed = updatePreferencesSchema.safeParse(rawInput || {});
    if (!parsed.success) {
      throw createHttpError(400, 'invalid_request', parsed.error.issues[0]?.message || 'Invalid request body');
    }

    const current = user.notification_preferences || createDefaultNotificationPreferences();
    const next = mergePreferences(current, parsed.data);

    if (next.whatsapp_enabled && !next.whatsapp_phone_e164) {
      throw createHttpError(400, 'invalid_request', 'whatsapp_phone_e164 is required when whatsapp_enabled=true');
    }

    if (next.whatsapp_phone_e164 && !isValidE164(next.whatsapp_phone_e164)) {
      throw createHttpError(400, 'invalid_request', 'whatsapp_phone_e164 must be a valid E.164 number');
    }

    if (current.whatsapp_phone_e164 !== next.whatsapp_phone_e164) {
      next.whatsapp_phone_verified = false;
    } else {
      next.whatsapp_phone_verified = current.whatsapp_phone_verified || false;
    }

    next.updated_at = new Date().toISOString();

    await usersRepository.updatePreferences(uid, next);
    return next;
  }

  return {
    getPreferences,
    updatePreferences,
  };
}

module.exports = {
  createNotificationPreferencesService,
};
