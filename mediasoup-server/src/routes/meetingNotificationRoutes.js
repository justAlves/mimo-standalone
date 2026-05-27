const express = require('express');
const { EVENT_PATH_TO_TYPE } = require('../services/notificationDispatchService');

const EVENT_ROLES = Object.freeze({
  invite: ['superuser', 'hospital', 'attendant', 'proctor'],
  reminder: ['superuser', 'hospital', 'attendant', 'proctor'],
  starting: ['superuser', 'proctor'],
  cancelled: ['superuser', 'hospital', 'attendant', 'proctor'],
});

function createMeetingNotificationRouter(context) {
  const router = express.Router();
  const requireSession = context.requireSession;
  const service = context.notificationDispatchService;

  Object.keys(EVENT_PATH_TO_TYPE).forEach((eventPath) => {
    router.post(
      `/api/v1/meetings/:id/notifications/whatsapp/${eventPath}`,
      requireSession,
      context.requireRole(EVENT_ROLES[eventPath]),
      async (req, res, next) => {
        try {
          const body = await service.dispatchManual(EVENT_PATH_TO_TYPE[eventPath], req.params.id, req.body, req.currentUser);
          return res.status(200).json(body);
        } catch (error) {
          return next(error);
        }
      }
    );
  });

  return router;
}

module.exports = {
  createMeetingNotificationRouter,
};
