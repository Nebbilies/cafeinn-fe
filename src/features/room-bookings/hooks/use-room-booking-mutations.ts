'use client';

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { invalidateMaintenanceImpacts } from '../../study-rooms/index';
import { apiErrorCode, roomBookingKeys, slotErrorCodes } from '../api/room-bookings.queries';
import {
  cancelGuestBooking, createOnlineBooking, exchangeManagementToken, lookupBookings, requestBookingChallenge,
} from '../api/public-room-bookings.api';
import { cancelRoomBooking, createStaffBooking, markRoomBookingNoShow } from '../api/staff-room-bookings.api';
import type { RoomBooking } from '../schemas/room-booking.schema';

// Booking mutations change availability, the staff schedule and the list. None of them retry:
// the contract has no idempotency keys yet (see "Backend gaps").

async function refreshBookings(client: QueryClient, booking?: RoomBooking) {
  if (booking) client.setQueryData(roomBookingKeys.detail(booking.id), booking);
  await Promise.all([
    client.invalidateQueries({ queryKey: roomBookingKeys.availability }),
    client.invalidateQueries({ queryKey: roomBookingKeys.schedule }),
    client.invalidateQueries({ queryKey: roomBookingKeys.bookings }),
    // Which bookings hold a room decides the maintenance preview.
    invalidateMaintenanceImpacts(client),
  ]);
}

/** A lost slot means the cached grid is stale; other errors (wrong code, invalid input) change nothing. */
function refreshAfterSlotError(client: QueryClient, error: unknown) {
  const code = apiErrorCode(error);
  if (code && slotErrorCodes.has(code)) void refreshBookings(client);
}

export function useRequestBookingChallenge() {
  return useMutation({ mutationFn: requestBookingChallenge });
}

export function useCreateOnlineBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: createOnlineBooking,
    onSuccess: () => refreshBookings(client),
    onError: (error) => refreshAfterSlotError(client, error),
  });
}

export function useExchangeManagementToken() {
  return useMutation({ mutationFn: exchangeManagementToken });
}

export function useLookupBookings() {
  return useMutation({ mutationFn: lookupBookings });
}

export function useCancelGuestBooking() {
  const client = useQueryClient();
  return useMutation({ mutationFn: cancelGuestBooking, onSuccess: () => refreshBookings(client) });
}

export function useCreateStaffBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: createStaffBooking,
    onSuccess: (booking) => refreshBookings(client, booking),
    onError: (error) => refreshAfterSlotError(client, error),
  });
}

export function useCancelRoomBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => cancelRoomBooking(id, { reason }),
    onSuccess: (booking) => refreshBookings(client, booking),
  });
}

export function useMarkRoomBookingNoShow() {
  const client = useQueryClient();
  return useMutation({ mutationFn: markRoomBookingNoShow, onSuccess: (booking) => refreshBookings(client, booking) });
}
