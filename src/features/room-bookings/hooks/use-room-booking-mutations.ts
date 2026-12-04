'use client';

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { roomBookingKeys } from '../api/room-bookings.queries';
import {
  cancelGuestBooking, createOnlineBooking, lookupBookings, requestEmailVerification,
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
  ]);
}

export function useRequestEmailVerification() {
  return useMutation({ mutationFn: requestEmailVerification });
}

export function useCreateOnlineBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: createOnlineBooking,
    onSettled: () => refreshBookings(client),
  });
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
  return useMutation({ mutationFn: createStaffBooking, onSettled: (booking) => refreshBookings(client, booking) });
}

export function useCancelRoomBooking() {
  const client = useQueryClient();
  return useMutation({ mutationFn: cancelRoomBooking, onSuccess: (booking) => refreshBookings(client, booking) });
}

export function useMarkRoomBookingNoShow() {
  const client = useQueryClient();
  return useMutation({ mutationFn: markRoomBookingNoShow, onSuccess: (booking) => refreshBookings(client, booking) });
}
