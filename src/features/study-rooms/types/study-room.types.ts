export const studyRoomStatuses = ['ACTIVE', 'MAINTENANCE'] as const;
export type StudyRoomStatus = (typeof studyRoomStatuses)[number];

export type { StudyRoom } from '../schemas/study-room.schema.ts';

/** What the room form produces; the API layer turns it into a create or patch body. */
export type StudyRoomInput = {
  code: string;
  name: string;
  capacity: number;
  hourlyRate: number;
  minimumDurationMinutes: number;
  amenities: string;
};
