const express = require('express');

function createNotificationHistoryRouter(context) {
  const router = express.Router();
  const requireSession = context.requireSession;
  const service = context.notificationHistoryService;

  router.get('/api/v1/meetings/:id/notifications', requireSession, async (req, res, next) => {
    try {
      const response = await service.listMeetingNotifications(req.params.id, req.query, req.currentUser);
      return res.json(response);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/v1/notifications/:id', requireSession, async (req, res, next) => {
    try {
      const response = await service.getNotificationById(req.params.id, req.currentUser);
      return res.json(response);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = {
  createNotificationHistoryRouter,
};
