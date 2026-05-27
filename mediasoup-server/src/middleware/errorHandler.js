function errorHandler(error, req, res, next) {
  const status = Number.isInteger(error.status) ? error.status : 500;
  const detail = error.detail || 'internal_error';

  if (status >= 500) {
    console.error('API error:', error);
  }

  res.status(status).json({
    detail,
    message: error.message || detail,
  });
}

module.exports = {
  errorHandler,
};
