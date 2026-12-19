'use client';

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { roomBookingKeys } from '../../room-bookings/index';
import { createStudyRoom, deleteStudyRoom, enterMaintenance, exitMaintenance, updateStudyRoom } from '../api/study-rooms.api';
import { invalidateMaintenanceImpacts } from '../api/study-room-keys';
import { studyRoomErrorCode, studyRoomKeys } from '../api/study-rooms.queries';
import type { CreateStudyRoomBody, EnterMaintenanceBody, PatchStudyRoomBody } from '../schemas/study-room.schema';

// Room writes change the directory and what the booking screens show about rooms. None retries, and
// none updates the cache by hand: the answer of the server is read again.

async function refreshRooms(client: QueryClient) {
  await Promise.all([
    client.invalidateQueries({ queryKey: studyRoomKeys.all }),
    invalidateMaintenanceImpacts(client),
    client.invalidateQueries({ queryKey: roomBookingKeys.availability }),
    client.invalidateQueries({ queryKey: roomBookingKeys.schedule }),
    client.invalidateQueries({ queryKey: roomBookingKeys.bookings }),
  ]);
}

/** A room that is gone or whose rules changed means the list on screen is out of date. */
function refreshAfterError(client: QueryClient, error: unknown) {
  const code = studyRoomErrorCode(error);
  if (code === 'ROOM_NOT_FOUND' || code === 'ROOM_NOT_IN_MAINTENANCE' || code === 'ROOM_ALREADY_IN_MAINTENANCE' || code?.startsWith('ROOM_HAS_') || code === 'ROOM_IN_USE') void client.invalidateQueries({ queryKey: studyRoomKeys.all });
}

export function useCreateStudyRoom() {
  const client = useQueryClient();
  return useMutation({ mutationFn: (body: CreateStudyRoomBody) => createStudyRoom(body), onSuccess: () => refreshRooms(client) });
}

export function useUpdateStudyRoom() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: PatchStudyRoomBody }) => updateStudyRoom(id, body),
    onSuccess: () => refreshRooms(client),
    onError: (error) => refreshAfterError(client, error),
  });
}

export function useDeleteStudyRoom() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteStudyRoom(id),
    onSuccess: () => refreshRooms(client),
    onError: (error) => refreshAfterError(client, error),
  });
}

/** Enters maintenance; the answer lists the guests to call (L8). A changed plan is read again by the dialog (L7). */
export function useEnterMaintenance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: EnterMaintenanceBody }) => enterMaintenance(id, body),
    onSuccess: () => refreshRooms(client),
    onError: (error) => refreshAfterError(client, error),
  });
}

export function useExitMaintenance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => exitMaintenance(id),
    onSuccess: () => refreshRooms(client),
    onError: (error) => refreshAfterError(client, error),
  });
}
