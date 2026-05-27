function createRequireRole(allowedRoles) {
  const normalizedRoles = new Set(allowedRoles);

  return function requireRole(req, res, next) {
    if (!req.currentUser) {
      return res.status(401).json({ detail: 'unauthenticated', message: 'Authentication required' });
    }

    if (!normalizedRoles.has(req.currentUser.role)) {
      return res.status(403).json({ detail: 'forbidden', message: 'Insufficient role' });
    }

    return next();
  };
}

module.exports = {
  createRequireRole,
};
