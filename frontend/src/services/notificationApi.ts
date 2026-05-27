import { config } from '../config/environment';
import {
  NotificationDispatchResponse,
  NotificationEventPath,
  NotificationHistoryResponse,
  NotificationPreferences,
} from '../types/notifications';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.headers instanceof Headers) {
    init.headers.forEach((value, key) => {
      headers[key] = value;
    });
  } else if (Array.isArray(init?.headers)) {
    init?.headers.forEach(([key, value]) => {
      headers[key] = value;
    });
  } else if (init?.headers) {
    Object.assign(headers, init.headers);
  }

  if (init?.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    credentials: 'include',
    ...init,
    headers,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.message || errorBody.detail || 'API request failed');
  }

  return response.json();
}

export function getMyNotificationPreferences(): Promise<NotificationPreferences> {
  return request(`${config.apiBaseUrl}/api/v1/users/me/notification-preferences`, {
    headers: undefined,
  });
}

export function updateMyNotificationPreferences(payload: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
  return request(`${config.apiBaseUrl}/api/v1/users/me/notification-preferences`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function getUserNotificationPreferences(uid: string): Promise<NotificationPreferences> {
  return request(`${config.apiBaseUrl}/api/v1/users/${uid}/notification-preferences`, {
    headers: undefined,
  });
}

export function updateUserNotificationPreferences(uid: string, payload: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
  return request(`${config.apiBaseUrl}/api/v1/users/${uid}/notification-preferences`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function dispatchMeetingNotification(
  meetingId: string,
  eventPath: NotificationEventPath,
  payload: { recipient_uids: string[] | null; force: boolean }
): Promise<NotificationDispatchResponse> {
  return request(`${config.apiBaseUrl}/api/v1/meetings/${meetingId}/notifications/whatsapp/${eventPath}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listMeetingNotifications(
  meetingId: string,
  query: { event_type?: string; limit?: number; cursor?: string } = {}
): Promise<NotificationHistoryResponse> {
  const params = new URLSearchParams();
  if (query.event_type) {
    params.set('event_type', query.event_type);
  }
  if (query.limit) {
    params.set('limit', String(query.limit));
  }
  if (query.cursor) {
    params.set('cursor', query.cursor);
  }

  const suffix = params.toString() ? `?${params.toString()}` : '';
  return request(`${config.apiBaseUrl}/api/v1/meetings/${meetingId}/notifications${suffix}`, {
    headers: undefined,
  });
}
