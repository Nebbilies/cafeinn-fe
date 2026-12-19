import { simulateRequest } from '../../room-bookings/index.ts';
import {
  enterMaintenanceResultSchema, maintenanceImpactSchema, studyRoomPageSchema, studyRoomSchema,
  type CreateStudyRoomBody, type EnterMaintenanceBody, type EnterMaintenanceResult, type MaintenanceImpact, type PatchStudyRoomBody,
  type StudyRoom, type StudyRoomPage,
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


/** GET /rooms/:id/maintenance-impact: held bookings that need a resolution and rentals that block (L6). */
export async function getMaintenanceImpact(id: number, signal?: AbortSignal): Promise<MaintenanceImpact> {
  return maintenanceImpactSchema.parse(await simulateRequest((backend) => backend.getMaintenanceImpact(id), signal));
}

/** POST /rooms/:id/enter-maintenance with one resolution per held booking → 200 `{ manualContacts }`; needs `rooms.manage`. */
export async function enterMaintenance(id: number, body: EnterMaintenanceBody, signal?: AbortSignal): Promise<EnterMaintenanceResult> {
  return enterMaintenanceResultSchema.parse(await simulateRequest((backend) => backend.enterMaintenance(id, body), signal));
}

/** POST /rooms/:id/exit-maintenance → 204; needs `rooms.manage`. */
export async function exitMaintenance(id: number, signal?: AbortSignal): Promise<void> {
  await simulateRequest((backend) => void backend.exitMaintenance(id), signal);
}
