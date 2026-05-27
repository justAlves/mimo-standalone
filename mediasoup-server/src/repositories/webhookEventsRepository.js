const crypto = require('crypto');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createId() {
  if (typeof crypto.randomUUID === 'function') {
    return `whk_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }

  return `whk_${crypto.randomBytes(6).toString('hex')}`;
}

function createWebhookEventsRepository(store) {
  function list() {
    return clone(store.read().webhookEvents || []);
  }

  function findByProviderMessageIdAndStatus(providerMessageId, status) {
    return list().find((item) => item.provider_message_id === providerMessageId && item.status === status) || null;
  }

  function create(event) {
    const nextEvent = {
      id: event.id || createId(),
      ...clone(event),
    };

    const state = store.update((draft) => {
      draft.webhookEvents.push(nextEvent);
      return draft;
    });

    return clone(state.webhookEvents.find((item) => item.id === nextEvent.id));
  }

  return {
    list,
    findByProviderMessageIdAndStatus,
    create,
  };
}

module.exports = {
  createWebhookEventsRepository,
};
