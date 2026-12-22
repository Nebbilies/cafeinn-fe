import { mutationOptions, type QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { orderKeys } from '../../orders/index.ts';
import { shiftKeys } from '../../shifts/api/shifts.queries.ts';
import { invalidateMaintenanceImpacts } from '../../study-rooms/index.ts';
import { liveOrdersEnabled, liveRoomsEnabled } from '../../../shared/config/env.ts';
import type { MoveResult, RoomRental } from '../schemas/room-rental.schema.ts';
import {
  apiErrorCode, isUnknownOutcome, rentalDataErrorCodes, rentalRefreshKeys, retryOnceAfterNetworkError, roomBookingKeys,
} from './room-bookings.queries.ts';
import { roomRentalKeys } from './room-rentals.queries.ts';
import {
  checkInRoomBooking, checkOutRoomRental, confirmRoomReady, extendRoomRental, moveRoomRental, walkInRoomRental,
} from './staff-room-rentals.api.ts';

function issuingSession(client: QueryClient) {
  const session = client.getQueryData(sessionQuery.queryKey);
  return session && { id: session.id, generation: session.sessionGeneration };
}

function sameSession(client: QueryClient, issued: ReturnType<typeof issuingSession>) {
  const current = client.getQueryData(sessionQuery.queryKey);
  return Boolean(issued?.generation && current?.id === issued.id && current.sessionGeneration === issued.generation);
}

function returnedRentals(result: RoomRental | MoveResult): RoomRental[] {
  return 'from' in result ? [result.from, result.to] : [result];
}

function refreshAfterRental(client: QueryClient, rentals: RoomRental[]) {
  for (const rental of rentals) client.setQueryData(roomRentalKeys.detail(rental.id), rental);
  void client.invalidateQueries({ queryKey: roomBookingKeys.availability });
  void client.invalidateQueries({ queryKey: roomBookingKeys.schedule });
  void client.invalidateQueries({ queryKey: roomBookingKeys.bookings });
  void invalidateMaintenanceImpacts(client);
  void client.invalidateQueries({ queryKey: shiftKeys.all }); // the backlog (BL-063 S7)
  // Other rentals (an order shared through a transfer) may show changed totals.
  void client.invalidateQueries({
    queryKey: roomRentalKeys.all,
    predicate: ({ queryKey }) => queryKey[2] !== 'detail' || !rentals.some(({ id }) => queryKey[3] === id),
  });
}

type RentalWrite = 'checkIn' | 'walkIn' | 'extend' | 'move' | 'checkout' | 'ready';

function rentalWriteOptions<TVariables, TData extends RoomRental | MoveResult>(
  client: QueryClient,
  operation: RentalWrite,
  mutationFn: (variables: TVariables) => Promise<TData>,
  rentalId?: (variables: TVariables) => number,
) {
  const refreshOrders = liveRoomsEnabled && liveOrdersEnabled && operation !== 'extend';
  return mutationOptions({
    mutationFn,
    // Checkout and ready are replay-safe (R15, D28). Other writes are sent once.
    retry: operation === 'checkout' || operation === 'ready' ? retryOnceAfterNetworkError : false,
    onMutate: () => issuingSession(client),
    onSuccess: async (result, _variables, issued) => {
      if (!sameSession(client, issued)) return;
      const rentals = returnedRentals(result);
      await Promise.all(rentals.map(({ id }) => client.cancelQueries({ queryKey: roomRentalKeys.detail(id), exact: true })));
      if (!sameSession(client, issued)) return;

      if (operation === 'checkout') {
        client.removeQueries({ queryKey: roomRentalKeys.checkoutPreview(rentals[0].id), exact: true });
      }
      refreshAfterRental(client, rentals);
      if (refreshOrders) void client.invalidateQueries({ queryKey: orderKeys.all });
    },
    onError: (error, variables, issued) => {
      if (!sameSession(client, issued)) return;
      const id = rentalId?.(variables);
      const code = apiErrorCode(error);
      const unknownOutcome = isUnknownOutcome(error);
      if (code === 'SHIFT_NOT_OPEN') void client.invalidateQueries({ queryKey: shiftKeys.all });
      if (unknownOutcome || (code && rentalDataErrorCodes.has(code))) {
        for (const queryKey of rentalRefreshKeys({ rentalId: id, moveOptions: operation === 'move' })) {
          void client.invalidateQueries({ queryKey });
        }
        if (unknownOutcome && refreshOrders) void client.invalidateQueries({ queryKey: orderKeys.all });
      } else if (id !== undefined) {
        // Refused moves and readiness confirmations can change the options or blockers.
        if (operation === 'move') void client.invalidateQueries({ queryKey: roomRentalKeys.moveOptions(id) });
        if (operation === 'ready') void client.invalidateQueries({ queryKey: roomRentalKeys.detail(id) });
      }
    },
  });
}

export const checkInOptions = (client: QueryClient) => rentalWriteOptions(client, 'checkIn',
  ({ bookingId, guestCount }: { bookingId: number; guestCount: number }) => checkInRoomBooking(bookingId, { guestCount }));

export const walkInOptions = (client: QueryClient) => rentalWriteOptions(client, 'walkIn', walkInRoomRental);

export const extendOptions = (client: QueryClient) => rentalWriteOptions(client, 'extend',
  ({ id, expectedCheckoutAt, reason }: { id: number; expectedCheckoutAt: string; reason?: string }) =>
    extendRoomRental(id, { expectedCheckoutAt, reason }), ({ id }) => id);

export const moveOptions = (client: QueryClient) => rentalWriteOptions(client, 'move',
  ({ id, roomId, reason }: { id: number; roomId: number; reason?: string }) =>
    moveRoomRental(id, { roomId, reason }), ({ id }) => id);

export const checkoutOptions = (client: QueryClient) => rentalWriteOptions(client, 'checkout', checkOutRoomRental, (id) => id);

export const readyOptions = (client: QueryClient) => rentalWriteOptions(client, 'ready', confirmRoomReady, (id) => id);
