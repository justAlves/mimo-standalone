function createProviderError(code, message, extra = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, extra);
  return error;
}

class WhatsAppProvider {
  async sendText() {
    throw new Error('sendText must be implemented by the provider adapter');
  }
}

module.exports = {
  WhatsAppProvider,
  createProviderError,
};
