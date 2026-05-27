const express = require('express');
const { resolveRequestSession } = require('../middleware/requireSession');

function createAuthSessionRouter(context) {
  const router = express.Router();

  router.get('/api/v1/session', async (req, res, next) => {
    try {
      const session = await resolveRequestSession(req, context);
      if (!session) {
        return res.json({
          authenticated: false,
          session: null,
          user: null,
          auth: {
            googleConfigured: context.env.googleAuthConfigured,
          },
        });
      }

      return res.json({
        authenticated: true,
        session: {
          id: session.authSession?.id || null,
          expiresAt: session.authSession?.expiresAt || null,
        },
        user: {
          uid: session.user.uid,
          email: session.user.email,
          name: session.user.name,
          role: session.user.role,
        },
        auth: {
          googleConfigured: context.env.googleAuthConfigured,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = {
  createAuthSessionRouter,
};
