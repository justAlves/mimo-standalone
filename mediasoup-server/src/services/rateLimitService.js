const COUNTABLE_STATUSES = new Set(['queued', 'sent', 'delivered', 'read']);

function createRateLimitService(notificationsRepository, clock) {
  async function getRecentCount(recipientUid) {
    const cutoff = clock.now().getTime() - (24 * 60 * 60 * 1000);
    return (await notificationsRepository.listByRecipientUid(recipientUid)).filter((notification) => {
      return COUNTABLE_STATUSES.has(notification.status) && new Date(notification.created_at).getTime() >= cutoff;
    }).length;
  }

  async function canSend(recipientUid) {
    return (await getRecentCount(recipientUid)) < 10;
  }

  return {
    getRecentCount,
    canSend,
  };
}

module.exports = {
  createRateLimitService,
};
