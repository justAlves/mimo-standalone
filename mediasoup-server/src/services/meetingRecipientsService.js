const { createHttpError } = require('../lib/httpErrors');

function unique(items) {
  return Array.from(new Set(items.filter(Boolean)));
}

function getMeetingParticipantUids(meeting) {
  return unique([
    meeting.surgeon_uid,
    ...(meeting.proctor_uids || []),
    ...(meeting.collaborator_uids || []),
  ]);
}

function createMeetingRecipientsService(meetingsRepository, usersRepository) {
  async function resolveMeeting(meetingId) {
    const meeting = await meetingsRepository.findById(meetingId);
    if (!meeting) {
      throw createHttpError(404, 'meeting_not_found', 'Meeting not found');
    }

    return meeting;
  }

  async function resolveRecipients(meetingId, recipientUids) {
    const meeting = await resolveMeeting(meetingId);
    const participantUids = getMeetingParticipantUids(meeting);

    if (Array.isArray(recipientUids)) {
      const invalid = recipientUids.filter((uid) => !participantUids.includes(uid));
      if (invalid.length > 0) {
        throw createHttpError(422, 'recipients_not_on_meeting', 'One or more recipients are not on the meeting', {
          invalidRecipientUids: invalid,
        });
      }
    }

    const resolvedUids = Array.isArray(recipientUids)
      ? unique(recipientUids)
      : participantUids;

    return {
      meeting,
      recipients: (await Promise.all(
        resolvedUids.map((uid) => usersRepository.findByUid(uid))
      )).filter(Boolean),
    };
  }

  function isMeetingParticipant(meeting, uid) {
    return getMeetingParticipantUids(meeting).includes(uid);
  }

  return {
    resolveMeeting,
    resolveRecipients,
    getMeetingParticipantUids,
    isMeetingParticipant,
  };
}

module.exports = {
  createMeetingRecipientsService,
  getMeetingParticipantUids,
};
