import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { queryString } from '../../../shared/api/query-string.ts';
import { liveRoomsEnabled, publicEnvironment } from '../../../shared/config/env.ts';
import { simulateRequest } from '../../room-bookings/index.ts';
import {
  enterMaintenanceResultSchema, maintenanceImpactSchema, studyRoomPageSchema, studyRoomSchema,
  type CreateStudyRoomBody, type EnterMaintenanceBody, type EnterMaintenanceResult, type MaintenanceImpact, type PatchStudyRoomBody,
  type StudyRoom, type StudyRoomPage,
} from '../schemas/study-room.schema.ts';
import type { StudyRoomCriteria } from '../study-room-list.ts';

// Every function answers what the backend answers: with NEXT_PUBLIC_LIVE_ROOMS on it calls the path in its
// comment, otherwise it runs on the fixture backend.
const rooms = `${publicEnvironment.apiBaseUrl}/rooms`;

/** Empty amenities text is sent as `null`, which clears the field on the backend. */
const amenitiesBody = <T extends { amenities?: string | null }>(body: T): T =>
  typeof body.amenities === 'string' && body.amenities.trim() === '' ? { ...body, amenities: null } : body;

/** GET /rooms?page&pageSize&search&status&sort */
export async function listStudyRooms(criteria: StudyRoomCriteria, signal?: AbortSignal): Promise<StudyRoomPage> {
  if (!liveRoomsEnabled) return studyRoomPageSchema.parse(await simulateRequest((backend) => backend.listStudyRooms(criteria), signal));
  // `capacity` is a fixture-only filter (D44): the backend would refuse it, so it is never sent.
  const query = queryString({ page: criteria.page, pageSize: criteria.pageSize, search: criteria.search.trim(), status: criteria.status, sort: criteria.sort });
  return studyRoomPageSchema.parse(await requestStaffJson(`${rooms}${query}`, 'GET', undefined, signal));
}

/** GET /rooms/:id */
export async function getStudyRoom(id: number, signal?: AbortSignal): Promise<StudyRoom> {
  if (!liveRoomsEnabled) return studyRoomSchema.parse(await simulateRequest((backend) => backend.getStudyRoom(id), signal));
  return studyRoomSchema.parse(await requestStaffJson(`${rooms}/${id}`, 'GET', undefined, signal));
}

/** POST /rooms → 201; needs `rooms.manage`. */
export async function createStudyRoom(body: CreateStudyRoomBody, signal?: AbortSignal): Promise<StudyRoom> {
  const sent = amenitiesBody(body);
  if (!liveRoomsEnabled) return studyRoomSchema.parse(await simulateRequest((backend) => backend.createStudyRoom(sent), signal));
  return studyRoomSchema.parse(await requestStaffJson(rooms, 'POST', sent, signal));
}

/** PATCH /rooms/:id with only the changed fields; needs `rooms.manage`. */
export async function updateStudyRoom(id: number, body: PatchStudyRoomBody, signal?: AbortSignal): Promise<StudyRoom> {
  const sent = amenitiesBody(body);
  if (!liveRoomsEnabled) return studyRoomSchema.parse(await simulateRequest((backend) => backend.updateStudyRoom(id, sent), signal));
  return studyRoomSchema.parse(await requestStaffJson(`${rooms}/${id}`, 'PATCH', sent, signal));
}

/** DELETE /rooms/:id → 204 (a soft delete); needs `rooms.manage`. */
export async function deleteStudyRoom(id: number, signal?: AbortSignal): Promise<void> {
  if (!liveRoomsEnabled) await simulateRequest((backend) => backend.deleteStudyRoom(id), signal);
  else await requestStaffJson(`${rooms}/${id}`, 'DELETE', undefined, signal);
}


/** GET /rooms/:id/maintenance-impact: held bookings that need a resolution and rentals that block (L6). */
export async function getMaintenanceImpact(id: number, signal?: AbortSignal): Promise<MaintenanceImpact> {
  if (!liveRoomsEnabled) return maintenanceImpactSchema.parse(await simulateRequest((backend) => backend.getMaintenanceImpact(id), signal));
  return maintenanceImpactSchema.parse(await requestStaffJson(`${rooms}/${id}/maintenance-impact`, 'GET', undefined, signal));
}

/** POST /rooms/:id/enter-maintenance with one resolution per held booking → 200 `{ manualContacts }`; needs `rooms.manage`. */
export async function enterMaintenance(id: number, body: EnterMaintenanceBody, signal?: AbortSignal): Promise<EnterMaintenanceResult> {
  if (!liveRoomsEnabled) return enterMaintenanceResultSchema.parse(await simulateRequest((backend) => backend.enterMaintenance(id, body), signal));
  return enterMaintenanceResultSchema.parse(await requestStaffJson(`${rooms}/${id}/enter-maintenance`, 'POST', body, signal));
}

/** POST /rooms/:id/exit-maintenance → 204; needs `rooms.manage`. */
export async function exitMaintenance(id: number, signal?: AbortSignal): Promise<void> {
  if (!liveRoomsEnabled) await simulateRequest((backend) => void backend.exitMaintenance(id), signal);
  else await requestStaffJson(`${rooms}/${id}/exit-maintenance`, 'POST', undefined, signal);
}
