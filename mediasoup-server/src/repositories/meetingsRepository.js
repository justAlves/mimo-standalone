function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createMeetingsRepository(store) {
  function list() {
    return clone(store.read().meetings);
  }

  function findById(id) {
    return list().find((meeting) => meeting.id === id) || null;
  }

  return {
    list,
    findById,
  };
}

module.exports = {
  createMeetingsRepository,
};
