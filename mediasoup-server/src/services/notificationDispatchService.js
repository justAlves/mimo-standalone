const { z } = require('zod');
const { isValidE164 } = require('../lib/e164');

const requestSchema = z.object({
  recipient_uids: z.array(z.string()).nullable().optional(),
  force: z.boolean().optional(),
});

const EVENT_PATH_TO_TYPE = Object.freeze({
  invite: 'meeting_invite',
  reminder: 'meeting_reminder',
  starting: 'meeting_starting',
  cancelled: 'meeting_cancelled',
});

function formatMeetingDateTime(isoValue) {
  if (!isoValue) {
    return null;
  }

  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(date);
}

function formatTimeRemaining(targetIso, nowDate) {
  if (!targetIso) {
    return null;
  }

  const target = new Date(targetIso);
  if (Number.isNaN(target.getTime())) {
    return null;
  }

  const diffMs = target.getTime() - nowDate.getTime();
  if (diffMs <= 0) {
    return 'O horário previsto já começou ou passou.';
  }

  const diffMinutes = Math.round(diffMs / 60000);
  if (diffMinutes < 60) {
    return `Faltam cerca de ${diffMinutes} min.`;
  }

  const hours = Math.floor(diffMinutes / 60);
  const minutes = diffMinutes % 60;
  if (hours < 24) {
    if (minutes === 0) {
      return `Faltam cerca de ${hours} h.`;
    }

    return `Faltam cerca de ${hours} h ${minutes} min.`;
  }

  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  if (remainingHours === 0) {
    return `Faltam cerca de ${days} dia(s).`;
  }

  return `Faltam cerca de ${days} dia(s) e ${remainingHours} h.`;
}

function buildMessage(eventType, meeting, now = new Date()) {
  const title = meeting.title || meeting.id;
  const scheduledText = formatMeetingDateTime(meeting.scheduled_at);
  const startedText = formatMeetingDateTime(meeting.started_at);
  const remainingText = formatTimeRemaining(meeting.scheduled_at, now);

  switch (eventType) {
    case 'meeting_invite':
      return [
        'MIMO',
        `Convite para a reunião "${title}".`,
        `ID da reunião: ${meeting.id}.`,
        scheduledText ? `Data prevista: ${scheduledText}.` : null,
        'Você receberá novas atualizações por este canal.',
      ].filter(Boolean).join('\n');
    case 'meeting_reminder':
      return [
        'MIMO',
        `Lembrete da reunião "${title}".`,
        `ID da reunião: ${meeting.id}.`,
        scheduledText ? `Data prevista: ${scheduledText}.` : null,
        remainingText,
      ].filter(Boolean).join('\n');
    case 'meeting_starting':
      return [
        'MIMO',
        `A reunião "${title}" está começando agora.`,
        `ID da reunião: ${meeting.id}.`,
        startedText ? `Início registrado: ${startedText}.` : null,
        scheduledText ? `Horário previsto: ${scheduledText}.` : null,
      ].filter(Boolean).join('\n');
    case 'meeting_cancelled':
      return [
        'MIMO',
        `A reunião "${title}" foi cancelada ou reagendada.`,
        `ID da reunião: ${meeting.id}.`,
        scheduledText ? `Horário anterior: ${scheduledText}.` : null,
        'Consulte o MIMO para confirmar os próximos passos.',
      ].filter(Boolean).join('\n');
    default:
      return [
        'MIMO',
        `Atualização da reunião "${title}".`,
        `ID da reunião: ${meeting.id}.`,
      ].join('\n');
  }
}

function getEventPreference(preferences, eventType) {
  return Boolean(preferences?.whatsapp_events?.[eventType]);
}

function createNotificationDispatchService(deps) {
  const {
    notificationsRepository,
    meetingRecipientsService,
    idempotencyService,
    rateLimitService,
    provider,
    clock,
  } = deps;

  async function dispatchManual(eventType, meetingId, requestBody, currentUser) {
    const parsed = requestSchema.safeParse(requestBody || {});
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const error = new Error(firstIssue.message);
      error.status = 400;
      error.detail = 'invalid_request';
      throw error;
    }

    const payload = {
      recipient_uids: Object.prototype.hasOwnProperty.call(parsed.data, 'recipient_uids')
        ? parsed.data.recipient_uids
        : null,
      force: parsed.data.force === true,
    };

    const { meeting, recipients } = await meetingRecipientsService.resolveRecipients(meetingId, payload.recipient_uids);
    const results = [];

    for (const user of recipients) {
      const preferences = user.notification_preferences || {};

      if (!preferences.whatsapp_enabled) {
        results.push({
          user_id: user.uid,
          notification_id: null,
          status: 'skipped',
          skip_reason: 'whatsapp_disabled',
        });
        continue;
      }

      if (!getEventPreference(preferences, eventType)) {
        results.push({
          user_id: user.uid,
          notification_id: null,
          status: 'skipped',
          skip_reason: 'event_muted',
        });
        continue;
      }

      if (!preferences.whatsapp_phone_e164) {
        results.push({
          user_id: user.uid,
          notification_id: null,
          status: 'skipped',
          skip_reason: 'no_phone',
        });
        continue;
      }

      if (!isValidE164(preferences.whatsapp_phone_e164)) {
        results.push({
          user_id: user.uid,
          notification_id: null,
          status: 'failed',
          error_code: 'INVALID_PHONE',
          error_message: 'Stored phone is not a valid E.164 number',
        });
        continue;
      }

      const idempotencyKey = idempotencyService.buildKey(meeting, eventType, user.uid);
      if (!payload.force && await idempotencyService.findDuplicate(idempotencyKey)) {
        results.push({
          user_id: user.uid,
          notification_id: null,
          status: 'skipped',
          skip_reason: 'duplicate_suppressed',
        });
        continue;
      }

      if (!await rateLimitService.canSend(user.uid)) {
        results.push({
          user_id: user.uid,
          notification_id: null,
          status: 'failed',
          error_code: 'RATE_LIMITED',
          error_message: 'Recipient exceeded 10 messages in 24h',
        });
        continue;
      }

      try {
        const providerResult = await provider.sendText({
          to: preferences.whatsapp_phone_e164,
          text: buildMessage(eventType, meeting, clock.now()),
        });

        const record = await notificationsRepository.create({
          channel: 'whatsapp',
          event_type: eventType,
          meeting_id: meeting.id,
          recipient_uid: user.uid,
          recipient_phone_e164: preferences.whatsapp_phone_e164,
          idempotency_key: idempotencyKey,
          status: 'queued',
          triggered_by: 'manual',
          triggered_by_uid: currentUser.uid,
          provider_message_id: providerResult.providerMessageId,
          provider_error_code: null,
          provider_error_message: null,
          provider_raw_response: providerResult.rawResponse,
          created_at: clock.nowIso(),
          sent_at: null,
          delivered_at: null,
          read_at: null,
          failed_at: null,
        });

        results.push({
          user_id: user.uid,
          notification_id: record.id,
          status: 'queued',
        });
      } catch (error) {
        results.push({
          user_id: user.uid,
          notification_id: null,
          status: 'failed',
          error_code: error.code || 'PROVIDER_UNAVAILABLE',
          error_message: error.message,
        });
      }
    }

    return {
      event_type: eventType,
      meeting_id: meeting.id,
      triggered_by: 'manual',
      dispatched_at: clock.nowIso(),
      results,
    };
  }

  return {
    EVENT_PATH_TO_TYPE,
    dispatchManual,
  };
}

module.exports = {
  createNotificationDispatchService,
  EVENT_PATH_TO_TYPE,
};
