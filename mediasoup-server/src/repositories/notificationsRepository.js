const crypto = require('crypto');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createId() {
  if (typeof crypto.randomUUID === 'function') {
    return `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }

  return `ntf_${crypto.randomBytes(6).toString('hex')}`;
}

function sortByCreatedAtDesc(items) {
  return items.slice().sort((left, right) => {
    const leftValue = new Date(left.created_at).getTime();
    const rightValue = new Date(right.created_at).getTime();
    if (leftValue !== rightValue) {
      return rightValue - leftValue;
    }

    return String(right.id).localeCompare(String(left.id));
  });
}

function createNotificationsRepository(store) {
  function list() {
    return sortByCreatedAtDesc(clone(store.read().notifications || []));
  }

  function findById(id) {
    return list().find((item) => item.id === id) || null;
  }

  function findByProviderMessageId(providerMessageId) {
    return list().find((item) => item.provider_message_id === providerMessageId) || null;
  }

  function create(record) {
    const nextRecord = {
      id: record.id || createId(),
      ...clone(record),
    };

    const state = store.update((draft) => {
      draft.notifications.push(nextRecord);
      return draft;
    });

    return clone(state.notifications.find((item) => item.id === nextRecord.id));
  }

  function update(id, patch) {
    const state = store.update((draft) => {
      const index = draft.notifications.findIndex((item) => item.id === id);
      if (index === -1) {
        return draft;
      }

      draft.notifications[index] = {
        ...draft.notifications[index],
        ...clone(patch),
      };
      return draft;
    });

    return clone(state.notifications.find((item) => item.id === id) || null);
  }

  function listByMeetingId(meetingId) {
    return list().filter((item) => item.meeting_id === meetingId);
  }

  function listByRecipientUid(recipientUid) {
    return list().filter((item) => item.recipient_uid === recipientUid);
  }

  return {
    list,
    findById,
    findByProviderMessageId,
    create,
    update,
    listByMeetingId,
    listByRecipientUid,
  };
}

module.exports = {
  createNotificationsRepository,
};
