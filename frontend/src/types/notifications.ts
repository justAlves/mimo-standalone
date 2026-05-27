export interface WhatsAppEventPreferences {
  meeting_invite: boolean;
  meeting_reminder: boolean;
  meeting_starting: boolean;
  meeting_cancelled: boolean;
}

export interface NotificationPreferences {
  whatsapp_enabled: boolean;
  whatsapp_phone_e164: string | null;
  whatsapp_phone_verified: boolean;
  whatsapp_events: WhatsAppEventPreferences;
  updated_at: string | null;
}

export interface SessionUser {
  uid: string;
  email: string;
  name: string;
  role: string;
}

export interface SessionResponse {
  authenticated: boolean;
  session: {
    id: string | null;
    expiresAt: string | null;
  } | null;
  user: SessionUser | null;
  auth: {
    googleConfigured: boolean;
  };
}

export type NotificationEventType =
  | 'meeting_invite'
  | 'meeting_reminder'
  | 'meeting_starting'
  | 'meeting_cancelled';

export type NotificationEventPath = 'invite' | 'reminder' | 'starting' | 'cancelled';

export interface NotificationRecipientResult {
  user_id: string;
  notification_id: string | null;
  status: 'queued' | 'skipped' | 'failed';
  skip_reason?: string | null;
  error_code?: string | null;
  error_message?: string | null;
}

export interface NotificationDispatchResponse {
  event_type: NotificationEventType;
  meeting_id: string;
  triggered_by: 'manual' | 'auto';
  dispatched_at: string;
  results: NotificationRecipientResult[];
}

export interface NotificationRecord {
  id: string;
  channel: 'whatsapp';
  event_type: NotificationEventType;
  meeting_id: string;
  recipient_uid: string;
  recipient_phone_e164: string;
  idempotency_key: string;
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  triggered_by: 'manual' | 'auto';
  triggered_by_uid: string | null;
  provider_message_id: string | null;
  provider_error_code: string | null;
  provider_error_message: string | null;
  created_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
}

export interface NotificationHistoryResponse {
  items: NotificationRecord[];
  next_cursor: string | null;
}
