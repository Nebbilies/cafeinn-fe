import type { QueryClient } from '@tanstack/react-query';
import type { StudyRoomCriteria } from '../study-room-list.ts';

// Query keys of the room directory. They live apart from the queries so that other features can
// invalidate them without loading the API functions.
export const studyRoomKeys = {
  all: ['private', 'study-rooms'] as const,
  list: (criteria: StudyRoomCriteria) => [...studyRoomKeys.all, 'list', criteria] as const,
  nextCode: ['private', 'study-rooms', 'next-code'] as const,
  impact: (roomId: number) => [...studyRoomKeys.all, roomId, 'maintenance-impact'] as const,
};

/** Whether a key is the maintenance impact of some room. */
export const isMaintenanceImpactKey = (key: readonly unknown[]) =>
  key[0] === 'private' && key[1] === 'study-rooms' && typeof key[2] === 'number' && key[3] === 'maintenance-impact';

/** Any booking write can change which bookings hold a room, so every impact preview is read again. */
export function invalidateMaintenanceImpacts(client: QueryClient) {
  return client.invalidateQueries({ predicate: (query) => isMaintenanceImpactKey(query.queryKey) });
}
