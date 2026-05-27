function createHttpError(status, detail, message, extra = {}) {
  const error = new Error(message || detail);
  error.status = status;
  error.detail = detail;
  Object.assign(error, extra);
  return error;
}

module.exports = {
  createHttpError,
};
