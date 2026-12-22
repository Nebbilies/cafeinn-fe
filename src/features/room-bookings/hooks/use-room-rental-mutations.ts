'use client';

import { useIsMutating, useMutation, useQueryClient, type QueryClient, type UseMutationOptions } from '@tanstack/react-query';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import {
  checkInOptions, checkoutOptions, extendOptions, moveOptions, readyOptions, walkInOptions,
} from '../api/room-rental-mutations.queries';

function useRentalWrite<TData, TVariables, TContext>(
  operation: string,
  id: number | null,
  options: (client: QueryClient) => UseMutationOptions<TData, Error, TVariables, TContext>,
) {
  const client = useQueryClient();
  const mutationKey = ['private', 'room-rentals', 'write', operation, id] as const;
  const filters = { mutationKey, exact: true };
  const mutation = useMutation({ ...options(client), mutationKey });
  // Form observers can unmount while the write is still pending in the cache.
  const pendingWrites = useIsMutating(filters);
  const singleFlight = useSingleFlight();
  const submit = (variables: TVariables, onDone: (data: TData) => void) => {
    if (client.isMutating(filters)) return;
    void singleFlight(() => mutation.mutateAsync(variables).then(onDone, () => undefined));
  };
  return { ...mutation, busy: mutation.isPending || pendingWrites > 0, submit };
}

export function useCheckInRoomBooking(bookingId: number) {
  return useRentalWrite('checkIn', bookingId, checkInOptions);
}

export function useWalkInRoomRental() {
  return useMutation(walkInOptions(useQueryClient()));
}

export function useExtendRoomRental(rentalId: number) {
  return useRentalWrite('extend', rentalId, extendOptions);
}

export function useMoveRoomRental(rentalId: number) {
  return useRentalWrite('move', rentalId, moveOptions);
}

export function useCheckOutRoomRental(rentalId: number) {
  return useRentalWrite('checkout', rentalId, checkoutOptions);
}

export function useConfirmRoomReady(rentalId: number | null) {
  return useRentalWrite('ready', rentalId, readyOptions);
}
