// Fixture surface of the study rooms for the composition root of the fixture backend. It holds the
// store only, never the API functions, so the backend can import it without a cycle.
export { createStudyRoomStore, StudyRoomError } from './api/study-room-store.ts';
