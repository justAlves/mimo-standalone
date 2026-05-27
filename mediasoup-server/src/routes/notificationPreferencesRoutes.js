const express = require('express');

function createNotificationPreferencesRouter(context) {
  const router = express.Router();
  const requireSession = context.requireSession;
  const requireSuperuser = context.requireRole(['superuser']);
  const service = context.notificationPreferencesService;

  router.get('/api/v1/users/me/notification-preferences', requireSession, async (req, res, next) => {
    try {
      return res.json(await service.getPreferences(req.currentUser.uid));
    } catch (error) {
      return next(error);
    }
  });

  router.put('/api/v1/users/me/notification-preferences', requireSession, async (req, res, next) => {
    try {
      return res.json(await service.updatePreferences(req.currentUser.uid, req.body));
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/v1/users/:uid/notification-preferences', requireSession, requireSuperuser, async (req, res, next) => {
    try {
      return res.json(await service.getPreferences(req.params.uid));
    } catch (error) {
      return next(error);
    }
  });

  router.put('/api/v1/users/:uid/notification-preferences', requireSession, requireSuperuser, async (req, res, next) => {
    try {
      return res.json(await service.updatePreferences(req.params.uid, req.body));
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = {
  createNotificationPreferencesRouter,
};
