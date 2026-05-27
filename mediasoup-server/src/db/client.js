const fs = require('fs');
const path = require('path');
const { mockUsers } = require('../seeds/mockUsers');
const { mockMeetings } = require('../seeds/mockMeetings');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createSeedData() {
  return {
    users: clone(mockUsers),
    meetings: clone(mockMeetings),
    notifications: [],
    webhookEvents: [],
  };
}

function ensureFileState(filePath, seedData) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(seedData, null, 2));
  }
}

function createDataStore(options = {}) {
  const filePath = !options.filePath || options.filePath === ':memory:' ? null : options.filePath;
  let memoryState = options.seedData ? clone(options.seedData) : createSeedData();

  if (filePath) {
    ensureFileState(filePath, memoryState);
  }

  function read() {
    if (!filePath) {
      return clone(memoryState);
    }

    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  }

  function write(nextState) {
    const cloned = clone(nextState);

    if (!filePath) {
      memoryState = cloned;
      return clone(memoryState);
    }

    fs.writeFileSync(filePath, JSON.stringify(cloned, null, 2));
    return clone(cloned);
  }

  function update(updater) {
    const current = read();
    const draft = clone(current);
    const result = updater(draft) || draft;
    return write(result);
  }

  function reset(seedData = createSeedData()) {
    return write(seedData);
  }

  return {
    read,
    write,
    update,
    reset,
  };
}

module.exports = {
  createDataStore,
  createSeedData,
};
