const mockMeetings = [
  {
    id: 'mtg_abc123',
    title: 'Standalone Demo Meeting',
    status: 'SCHEDULED',
    scheduled_at: '2026-05-27T18:00:00-03:00',
    updated_at: '2026-04-21T14:00:00Z',
    started_at: null,
    surgeon_uid: 'usr_surgeon_1',
    proctor_uids: ['usr_proctor_1'],
    collaborator_uids: ['usr_collab_1', 'usr_iamalves_jpg'],
    hospital_uid: 'usr_hospital_1',
    attendant_uid: 'usr_attendant_1',
  },
];

module.exports = {
  mockMeetings,
};
