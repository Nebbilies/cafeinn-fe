// Public surface used by other features until the study-room API exists.
export { studyRoomFixtures } from './fixtures/study-rooms.fixture.ts';
export type { StudyRoom } from './types/study-room.types.ts';
// Query keys other features invalidate after a booking write.
export { invalidateMaintenanceImpacts, studyRoomKeys } from './api/study-room-keys.ts';
