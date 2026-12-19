import { simulateRequest } from '../../room-bookings/index.ts';
import {
  studyRoomPageSchema, studyRoomSchema,
  type CreateStudyRoomBody, type PatchStudyRoomBody, type StudyRoom, type StudyRoomPage,
} from '../schemas/study-room.schema.ts';
import type { StudyRoomCriteria } from '../study-room-list.ts';

// Every function answers what the backend answers. For now each one runs on the fixture backend; the
// path in each comment is the endpoint it stands for.

/** Empty amenities text is sent as `null`, which clears the field on the backend. */
const amenitiesBody = <T extends { amenities?: string | null }>(body: T): T =>
  typeof body.amenities === 'string' && body.amenities.trim() === '' ? { ...body, amenities: null } : body;

/** GET /rooms?page&pageSize&search&status&sort */
export async function listStudyRooms(criteria: StudyRoomCriteria, signal?: AbortSignal): Promise<StudyRoomPage> {
  return studyRoomPageSchema.parse(await simulateRequest((backend) => backend.listStudyRooms(criteria), signal));
}

/** GET /rooms/:id */
export async function getStudyRoom(id: number, signal?: AbortSignal): Promise<StudyRoom> {
  return studyRoomSchema.parse(await simulateRequest((backend) => backend.getStudyRoom(id), signal));
}

/** POST /rooms → 201; needs `rooms.manage`. */
export async function createStudyRoom(body: CreateStudyRoomBody, signal?: AbortSignal): Promise<StudyRoom> {
  const sent = amenitiesBody(body);
  return studyRoomSchema.parse(await simulateRequest((backend) => backend.createStudyRoom(sent), signal));
}

/** PATCH /rooms/:id with only the changed fields; needs `rooms.manage`. */
export async function updateStudyRoom(id: number, body: PatchStudyRoomBody, signal?: AbortSignal): Promise<StudyRoom> {
  const sent = amenitiesBody(body);
  return studyRoomSchema.parse(await simulateRequest((backend) => backend.updateStudyRoom(id, sent), signal));
}

/** DELETE /rooms/:id → 204 (a soft delete); needs `rooms.manage`. */
export async function deleteStudyRoom(id: number, signal?: AbortSignal): Promise<void> {
  await simulateRequest((backend) => backend.deleteStudyRoom(id), signal);
}

