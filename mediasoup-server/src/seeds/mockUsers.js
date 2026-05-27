const DEFAULT_WHATSAPP_EVENTS = Object.freeze({
  meeting_invite: true,
  meeting_reminder: true,
  meeting_starting: true,
  meeting_cancelled: true,
});

function createDefaultNotificationPreferences(overrides = {}) {
  return {
    whatsapp_enabled: false,
    whatsapp_phone_e164: null,
    whatsapp_phone_verified: false,
    whatsapp_events: {
      ...DEFAULT_WHATSAPP_EVENTS,
      ...(overrides.whatsapp_events || {}),
    },
    updated_at: overrides.updated_at || null,
    ...overrides,
  };
}

const mockUsers = [
  {
    uid: 'usr_super_1',
    email: 'superuser@mimo.local',
    name: 'MIMO Superuser',
    role: 'superuser',
    notification_preferences: createDefaultNotificationPreferences({
      whatsapp_enabled: true,
      whatsapp_phone_e164: '+5511999990001',
    }),
  },
  {
    uid: 'usr_hospital_1',
    email: 'hospital@mimo.local',
    name: 'Hospital Admin',
    role: 'hospital',
    notification_preferences: createDefaultNotificationPreferences(),
  },
  {
    uid: 'usr_attendant_1',
    email: 'attendant@mimo.local',
    name: 'Front Desk',
    role: 'attendant',
    notification_preferences: createDefaultNotificationPreferences(),
  },
  {
    uid: 'usr_proctor_1',
    email: 'proctor@mimo.local',
    name: 'Remote Proctor',
    role: 'proctor',
    notification_preferences: createDefaultNotificationPreferences({
      whatsapp_enabled: true,
      whatsapp_phone_e164: '+5511999990002',
    }),
  },
  {
    uid: 'usr_surgeon_1',
    email: 'surgeon@mimo.local',
    name: 'Lead Surgeon',
    role: 'surgeon',
    notification_preferences: createDefaultNotificationPreferences({
      whatsapp_enabled: true,
      whatsapp_phone_e164: '+5511999990003',
    }),
  },
  {
    uid: 'usr_collab_1',
    email: 'collab@mimo.local',
    name: 'Clinical Collaborator',
    role: 'collaborator',
    notification_preferences: createDefaultNotificationPreferences(),
  },
];

module.exports = {
  DEFAULT_WHATSAPP_EVENTS,
  createDefaultNotificationPreferences,
  mockUsers,
};
