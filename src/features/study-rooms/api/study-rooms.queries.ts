import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import { nextStudyRoomCode, emptyStudyRoomCriteria, type StudyRoomCriteria } from '../study-room-list.ts';
import { studyRoomKeys } from './study-room-keys.ts';
import { getMaintenanceImpact, listStudyRooms } from './study-rooms.api.ts';

export { studyRoomKeys };

export function studyRoomListQueryOptions(criteria: StudyRoomCriteria) {
  return queryOptions({
    queryKey: studyRoomKeys.list(criteria),
    queryFn: ({ signal }) => listStudyRooms(criteria, signal),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
  });
}

/**
 * The code the create dialog suggests (L2): the next `P..` after the room created last, read from the
 * server by id order, since the list on screen is only one page.
 */
export function nextStudyRoomCodeQueryOptions() {
  const criteria: StudyRoomCriteria = { ...emptyStudyRoomCriteria, pageSize: 50, sort: 'id.asc' };
  return queryOptions({
    queryKey: studyRoomKeys.nextCode,
    queryFn: async ({ signal }) => {
      const first = await listStudyRooms(criteria, signal);
      const last = first.pagination.totalPages > 1 ? await listStudyRooms({ ...criteria, page: first.pagination.totalPages }, signal) : first;
      return nextStudyRoomCode(last.items);
    },
    staleTime: 0,
    retry: false,
  });
}

/** Which bookings an entry into maintenance would affect; always read fresh, since bookings change. */
export function maintenanceImpactQueryOptions(roomId: number) {
  return queryOptions({
    queryKey: studyRoomKeys.impact(roomId),
    queryFn: ({ signal }) => getMaintenanceImpact(roomId, signal),
    staleTime: 0,
    retry: false,
  });
}

const knownErrorCodes = new Set([
  'ROOM_CODE_EXISTS', 'ROOM_NOT_FOUND', 'ROOM_IN_USE', 'ROOM_HAS_FUTURE_BOOKING', 'ROOM_HAS_OUTSTANDING_CHARGE', 'ROOM_HAS_RENTAL_HISTORY',
  'ROOM_ALREADY_IN_MAINTENANCE', 'ROOM_NOT_IN_MAINTENANCE', 'ROOM_MAINTENANCE_PLAN_CHANGED', 'BOOKING_NOT_RESOLVABLE', 'ROOM_CAPACITY_EXCEEDED',
  'BOOKING_SLOT_TAKEN', 'ROOM_UNAVAILABLE', 'BOOKING_POLICY_INVALID', 'ROOM_POLICY_INVALID',
  'INVALID_INPUT', 'FORBIDDEN', 'RATE_LIMITED',
]);

export function studyRoomErrorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

/** Translation key for a room error; unknown codes get the generic text. */
export function studyRoomErrorKey(error: unknown): string {
  const code = studyRoomErrorCode(error);
  return code && knownErrorCodes.has(code) ? `studyRooms.apiErrors.${code}` : 'studyRooms.apiErrors.generic';
}
