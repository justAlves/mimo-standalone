function createClock(options = {}) {
  const nowFn = typeof options.now === 'function' ? options.now : () => new Date();

  return {
    now() {
      const value = nowFn();
      return value instanceof Date ? value : new Date(value);
    },
    nowIso() {
      return this.now().toISOString();
    },
  };
}

module.exports = {
  createClock,
};
