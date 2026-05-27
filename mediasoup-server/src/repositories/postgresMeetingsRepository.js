const { eq } = require('drizzle-orm');
const { meetings } = require('../db/schema');

function toDomainMeeting(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    title: row.title,
    status: row.status,
    scheduled_at: row.scheduledAt || null,
    updated_at: row.updatedAt,
    started_at: row.startedAt || null,
    surgeon_uid: row.surgeonUid,
    proctor_uids: Array.isArray(row.proctorUids) ? row.proctorUids : [],
    collaborator_uids: Array.isArray(row.collaboratorUids) ? row.collaboratorUids : [],
    hospital_uid: row.hospitalUid || null,
    attendant_uid: row.attendantUid || null,
  };
}

function createPostgresMeetingsRepository(database) {
  const { db } = database;

  async function list() {
    const rows = await db.select().from(meetings);
    return rows.map(toDomainMeeting);
  }

  async function findById(id) {
    const [row] = await db.select().from(meetings).where(eq(meetings.id, id)).limit(1);
    return toDomainMeeting(row);
  }

  return {
    list,
    findById,
  };
}

module.exports = {
  createPostgresMeetingsRepository,
};
