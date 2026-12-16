'use client';

import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { roomRentalKeys } from '@/features/room-bookings';
import { shiftKeys } from '@/features/shifts';
import { orderErrorCode, orderKeys, retryOnceOnNetworkError } from '../api/orders.queries';
import { prepareItems } from '../api/preparation.api';
import { preparationKeys } from '../api/preparation.queries';
import type { PrepareRequest } from '../schemas/preparation.schema';

export type PrepareItemsInput = { orderId: number } & PrepareRequest;

const prepareItemsKey = ['orders', 'prepare-items'] as const;

const staleCodes = new Set(['PREPARE_QUANTITY_INVALID', 'ORDER_ITEM_NOT_FOUND', 'PREPARATION_ORDER_NOT_FOUND', 'PREPARATION_CHANGED', 'PREPARATION_ALREADY_PROCESSED']);

/**
 * R13–R15: mark units prepared. The operation id is created once per user action, so the single
 * automatic retry after a network error cannot count twice. Refetches are not awaited.
 */
export function usePrepareItems() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: prepareItemsKey,
    mutationFn: ({ orderId, ...body }: PrepareItemsInput) => prepareItems(orderId, body),
    retry: retryOnceOnNetworkError,
    onSuccess: ({ order }) => {
      client.setQueryData(preparationKeys.detail(order.orderId), order);
      void client.invalidateQueries({ queryKey: preparationKeys.detail(order.orderId) });
      void client.invalidateQueries({ queryKey: preparationKeys.lists });
      void client.invalidateQueries({ queryKey: orderKeys.detail(order.orderId) });
      void client.invalidateQueries({ queryKey: orderKeys.openAll });
      void client.invalidateQueries({ queryKey: orderKeys.tableOrdersAll });
      void client.invalidateQueries({ queryKey: roomRentalKeys.all }); // BH10 ITEMS_PENDING
      void client.invalidateQueries({ queryKey: shiftKeys.all }); // the backlog (BL-063 S7)
    },
    onError: (error, { orderId }) => {
      if (!staleCodes.has(orderErrorCode(error) ?? '')) return;
      void client.invalidateQueries({ queryKey: preparationKeys.detail(orderId) });
      void client.invalidateQueries({ queryKey: preparationKeys.lists });
    },
  });
}

/**
 * Orders with a prepare operation in flight. Read from the mutation cache, so it stays right when
 * the page moves to another order while an operation still runs.
 */
export function usePendingPreparationOrderIds(): ReadonlySet<number> {
  const inputs = useMutationState({
    filters: { mutationKey: prepareItemsKey, status: 'pending' },
    select: (mutation) => mutation.state.variables as PrepareItemsInput | undefined,
  });
  return new Set(inputs.flatMap((input) => (input ? [input.orderId] : [])));
}
