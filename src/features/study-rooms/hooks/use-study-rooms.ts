'use client';

import { useQuery } from '@tanstack/react-query';
import { maintenanceImpactQueryOptions, nextStudyRoomCodeQueryOptions, studyRoomListQueryOptions } from '../api/study-rooms.queries';
import type { StudyRoomCriteria } from '../study-room-list';

/** One page of the room directory; criteria are part of the request and the query key (L1). */
export function useStudyRooms(criteria: StudyRoomCriteria, enabled = true) {
  return useQuery({ ...studyRoomListQueryOptions(criteria), enabled });
}

/** The held bookings and rentals that entering maintenance affects (L6); loaded while the dialog is open. */
export function useMaintenanceImpact(roomId: number | null) {
  return useQuery({ ...maintenanceImpactQueryOptions(roomId ?? 0), enabled: roomId !== null });
}

/** The code the create dialog suggests; loaded only while the dialog is open. */
export function useNextStudyRoomCode(enabled: boolean) {
  return useQuery({ ...nextStudyRoomCodeQueryOptions(), enabled });
}
