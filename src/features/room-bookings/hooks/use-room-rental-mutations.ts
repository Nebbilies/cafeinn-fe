'use client';

import { invalidateMaintenanceImpacts } from '../../study-rooms/index';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { shiftKeys } from '@/features/shifts';
import { ApiError } from '@/shared/api/api-error';
import { apiErrorCode, rentalDataErrorCodes, roomBookingKeys } from '../api/room-bookings.queries';
import { roomRentalKeys } from '../api/room-rentals.queries';
import {
  checkInRoomBooking, checkOutRoomRental, confirmRoomReady, extendRoomRental, moveRoomRental, walkInRoomRental,
} from '../api/staff-room-rentals.api';
import type { RoomRental } from '../schemas/room-rental.schema';

// Rental mutations change the rental, the schedule, availability and the booking list. Only
// checkout may retry (once, after a network error): the contract makes it idempotent (R15).
// Refetches are started but not awaited, so the mutation settles as soon as the server answered.

function refreshAfterRental(client: QueryClient, ...rentals: RoomRental[]) {
  for (const rental of rentals) client.setQueryData(roomRentalKeys.detail(rental.id), rental);
  void client.invalidateQueries({ queryKey: roomBookingKeys.availability });
  void client.invalidateQueries({ queryKey: roomBookingKeys.schedule });
  void client.invalidateQueries({ queryKey: roomBookingKeys.bookings });
  void invalidateMaintenanceImpacts(client); // held bookings and rentals decide the maintenance preview
  void client.invalidateQueries({ queryKey: shiftKeys.all }); // the backlog (BL-063 S7)
  // Other rentals (an order shared through a transfer) may show changed totals.
  void client.invalidateQueries({ queryKey: roomRentalKeys.all, predicate: (query) => !rentals.some((rental) => query.queryKey[3] === rental.id && query.queryKey[2] === 'detail') });
}

/** The data changed underneath (R20): refresh the rental and the schedule, or the shift, before the next try. */
function refreshAfterDataError(client: QueryClient, error: unknown, rentalId?: number) {
  const code = apiErrorCode(error);
  if (code === 'SHIFT_NOT_OPEN') void client.invalidateQueries({ queryKey: shiftKeys.all });
  if (!code || !rentalDataErrorCodes.has(code)) return;
  if (rentalId !== undefined) void client.invalidateQueries({ queryKey: roomRentalKeys.detail(rentalId) });
  void client.invalidateQueries({ queryKey: roomBookingKeys.schedule });
  void client.invalidateQueries({ queryKey: roomBookingKeys.bookings });
}

export function useCheckInRoomBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, guestCount }: { bookingId: number; guestCount: number }) => checkInRoomBooking(bookingId, { guestCount }),
    onSuccess: (rental) => refreshAfterRental(client, rental),
    onError: (error) => refreshAfterDataError(client, error),
  });
}

export function useWalkInRoomRental() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: walkInRoomRental,
    onSuccess: (rental) => refreshAfterRental(client, rental),
    onError: (error) => refreshAfterDataError(client, error),
  });
}

export function useExtendRoomRental() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, expectedCheckoutAt, reason }: { id: number; expectedCheckoutAt: string; reason?: string }) => extendRoomRental(id, { expectedCheckoutAt, reason }),
    onSuccess: (rental) => refreshAfterRental(client, rental),
    onError: (error, { id }) => refreshAfterDataError(client, error, id),
  });
}

export function useMoveRoomRental() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, roomId, reason }: { id: number; roomId: number; reason?: string }) => moveRoomRental(id, { roomId, reason }),
    onSuccess: ({ from, to }) => refreshAfterRental(client, from, to),
    onError: (error, { id }) => {
      refreshAfterDataError(client, error, id);
      void client.invalidateQueries({ queryKey: roomRentalKeys.moveOptions(id) });
    },
  });
}

export function useCheckOutRoomRental() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: checkOutRoomRental,
    retry: (failureCount, error) => failureCount < 1 && !(error instanceof ApiError),
    onSuccess: (rental) => {
      client.removeQueries({ queryKey: roomRentalKeys.checkoutPreview(rental.id) }); // D11: the result replaces the preview
      refreshAfterRental(client, rental);
    },
    onError: (error, id) => refreshAfterDataError(client, error, id),
  });
}

export function useConfirmRoomReady() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: confirmRoomReady,
    onSuccess: (rental) => refreshAfterRental(client, rental),
    onError: (error, id) => {
      refreshAfterDataError(client, error, id);
      void client.invalidateQueries({ queryKey: roomRentalKeys.detail(id) }); // blockers may have changed
    },
  });
}
