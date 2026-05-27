async function resolveRequestSession(req, context) {
  if (req.currentUser) {
    return {
      user: req.currentUser,
      authSession: req.authSession || null,
      authUser: req.authUser || null,
      source: req.sessionSource || 'cached',
    };
  }

  const { env, authContext, usersRepository } = context;
  const headerUid = req.headers['x-test-user-id'] || req.headers['x-test-user-uid'];
  const headerEmail = req.headers['x-test-user-email'];

  if ((env.allowTestSessionBypass || env.allowTestAuthHeaders) && (headerUid || headerEmail)) {
    const testUser = headerUid
      ? await usersRepository.findByUid(String(headerUid))
      : await usersRepository.findByEmail(String(headerEmail));

    if (!testUser) {
      return null;
    }

    req.currentUser = testUser;
    req.authSession = {
      id: 'test-session',
      expiresAt: null,
      token: null,
    };
    req.authUser = { email: testUser.email, name: testUser.name };
    req.sessionSource = 'test-header';

    return {
      user: testUser,
      authSession: req.authSession,
      authUser: req.authUser,
      source: req.sessionSource,
    };
  }

  let sessionResult;
  try {
    sessionResult = await authContext.auth.api.getSession({
      headers: authContext.fromNodeHeaders(req.headers),
    });
  } catch (error) {
    const message = String(error?.message || '');
    const code = String(error?.status || '');

    if (
      message.includes('Invalid Base64 character') ||
      code === 'INTERNAL_SERVER_ERROR'
    ) {
      return null;
    }

    throw error;
  }

  if (!sessionResult || !sessionResult.user) {
    return null;
  }

  const localUser = await usersRepository.ensureUserFromSession(
    sessionResult.user,
    env.defaultUserRole,
    env.roleOverridesByEmail
  );
  req.currentUser = localUser;
  req.authSession = sessionResult.session || null;
  req.authUser = sessionResult.user;
  req.sessionSource = 'better-auth';

  return {
    user: localUser,
    authSession: req.authSession,
    authUser: req.authUser,
    source: req.sessionSource,
  };
}

function createRequireSession(context) {
  return async function requireSession(req, res, next) {
    try {
      const session = await resolveRequestSession(req, context);
      if (!session) {
        return res.status(401).json({ detail: 'unauthorized', message: 'Authentication required' });
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = {
  createRequireSession,
  resolveRequestSession,
};
