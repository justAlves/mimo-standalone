import { useCallback, useEffect, useState } from 'react';
import {
  getMyNotificationPreferences,
  getUserNotificationPreferences,
  updateMyNotificationPreferences,
  updateUserNotificationPreferences,
} from '../services/notificationApi';
import { NotificationPreferences } from '../types/notifications';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  whatsapp_enabled: false,
  whatsapp_phone_e164: null,
  whatsapp_phone_verified: false,
  whatsapp_events: {
    meeting_invite: true,
    meeting_reminder: true,
    meeting_starting: true,
    meeting_cancelled: true,
  },
  updated_at: null,
};

interface UseNotificationPreferencesOptions {
  uid?: string | null;
  enabled?: boolean;
}

export function useNotificationPreferences(options: UseNotificationPreferencesOptions = {}) {
  const { uid = null, enabled = true } = options;
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [isLoading, setIsLoading] = useState(Boolean(enabled));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const loadPreferences = useCallback(async () => {
    if (!enabled) {
      setPreferences(DEFAULT_NOTIFICATION_PREFERENCES);
      setError('');
      setIsLoading(false);
      return DEFAULT_NOTIFICATION_PREFERENCES;
    }

    setIsLoading(true);
    setError('');

    try {
      const nextPreferences = uid
        ? await getUserNotificationPreferences(uid)
        : await getMyNotificationPreferences();
      setPreferences(nextPreferences);
      return nextPreferences;
    } catch (nextError) {
      const message = nextError instanceof Error ? nextError.message : 'Falha ao carregar preferências';
      setError(message);
      throw nextError;
    } finally {
      setIsLoading(false);
    }
  }, [enabled, uid]);

  const savePreferences = useCallback(async (nextPreferences: NotificationPreferences) => {
    setIsSaving(true);
    setError('');

    try {
      const savedPreferences = uid
        ? await updateUserNotificationPreferences(uid, nextPreferences)
        : await updateMyNotificationPreferences(nextPreferences);
      setPreferences(savedPreferences);
      return savedPreferences;
    } catch (nextError) {
      const message = nextError instanceof Error ? nextError.message : 'Falha ao salvar preferências';
      setError(message);
      throw nextError;
    } finally {
      setIsSaving(false);
    }
  }, [uid]);

  useEffect(() => {
    void loadPreferences().catch(() => undefined);
  }, [loadPreferences]);

  return {
    preferences,
    setPreferences,
    isLoading,
    isSaving,
    error,
    setError,
    loadPreferences,
    savePreferences,
  };
}
