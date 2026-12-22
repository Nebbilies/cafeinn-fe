'use client';

import { invalidateMaintenanceImpacts } from '../../study-rooms/index';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { orderKeys } from '@/features/orders';
import { shiftKeys } from '@/features/shifts';
import { liveOrdersEnabled, liveRoomsEnabled } from '@/shared/config/env';
import {
  apiErrorCode, isUnknownOutcome, rentalDataErrorCodes, rentalRefreshKeys, retryOnceAfterNetworkError, roomBookingKeys,
} from '../api/room-bookings.queries';
import { roomRentalKeys } from '../api/room-rentals.queries';
import {
  checkInRoomBooking, checkOutRoomRental, confirmRoomReady, extendRoomRental, moveRoomRental, walkInRoomRental,
} from '../api/staff-room-rentals.api';
import type { RoomRental } from '../schemas/room-rental.schema';

// Rental mutations change the rental, the schedule, availability and the booking list. Only checkout
// and the ready confirmation retry (once, after a network error): both are replay-safe (R15, D28).
// No write is resent after an unknown outcome (D27): the data is reloaded instead (N12). Refetches
// are started but not awaited, so the mutation settles as soon as the server answered.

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

/**
 * N13: with rooms and orders both on the backend, a rental that starts, moves or ends changes the POS room
 * list and an open order's room charge. In any other combination the POS and BH10 read different sources.
 */
function refreshOrders(client: QueryClient) {
  if (liveRoomsEnabled && liveOrdersEnabled) void client.invalidateQueries({ queryKey: orderKeys.all });
}

/**
 * The data changed underneath (R20) or the outcome is unknown (N12): refresh the rental, the schedule and
 * the bookings (and the move options of a transfer), or the shift, before the next try.
 */
function refreshAfterDataError(client: QueryClient, error: unknown, rentalId?: number, moveOptions = false) {
  const code = apiErrorCode(error);
  if (code === 'SHIFT_NOT_OPEN') void client.invalidateQueries({ queryKey: shiftKeys.all });
  if (!isUnknownOutcome(error) && !(code && rentalDataErrorCodes.has(code))) return;
  for (const queryKey of rentalRefreshKeys({ rentalId, moveOptions })) void client.invalidateQueries({ queryKey });
}

export function useCheckInRoomBooking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, guestCount }: { bookingId: number; guestCount: number }) => checkInRoomBooking(bookingId, { guestCount }),
    onSuccess: (rental) => { refreshAfterRental(client, rental); refreshOrders(client); },
    onError: (error) => refreshAfterDataError(client, error),
  });
}

export function useWalkInRoomRental() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: walkInRoomRental,
    onSuccess: (rental) => { refreshAfterRental(client, rental); refreshOrders(client); },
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
    onSuccess: ({ from, to }) => { refreshAfterRental(client, from, to); refreshOrders(client); },
    onError: (error, { id }) => {
      refreshAfterDataError(client, error, id, true);
      void client.invalidateQueries({ queryKey: roomRentalKeys.moveOptions(id) }); // a refused target may have changed
    },
  });
}

export function useCheckOutRoomRental() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: checkOutRoomRental,
    retry: retryOnceAfterNetworkError,
    onSuccess: (rental) => {
      client.removeQueries({ queryKey: roomRentalKeys.checkoutPreview(rental.id) }); // D11: the result replaces the preview
      refreshAfterRental(client, rental);
      refreshOrders(client);
    },
    onError: (error, id) => refreshAfterDataError(client, error, id),
  });
}

export function useConfirmRoomReady() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: confirmRoomReady,
    retry: retryOnceAfterNetworkError, // D28
    onSuccess: (rental) => { refreshAfterRental(client, rental); refreshOrders(client); },
    onError: (error, id) => {
      refreshAfterDataError(client, error, id);
      void client.invalidateQueries({ queryKey: roomRentalKeys.detail(id) }); // blockers may have changed
    },
  });
}
