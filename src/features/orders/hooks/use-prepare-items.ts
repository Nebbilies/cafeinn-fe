'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { roomRentalKeys } from '@/features/room-bookings';
import { orderErrorCode, orderKeys, retryOnceOnNetworkError } from '../api/orders.queries';
import { prepareItems } from '../api/preparation.api';
import { preparationKeys } from '../api/preparation.queries';
import type { PrepareRequest } from '../schemas/preparation.schema';

export type PrepareItemsInput = { orderId: number } & PrepareRequest;

const staleCodes = new Set(['PREPARE_QUANTITY_INVALID', 'ORDER_ITEM_NOT_FOUND', 'PREPARATION_ORDER_NOT_FOUND']);

/**
 * R13–R15: mark units prepared. The operation id is created once per user action, so the single
 * automatic retry after a network error cannot count twice. Refetches are not awaited.
 */
export function usePrepareItems() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, ...body }: PrepareItemsInput) => prepareItems(orderId, body),
    retry: retryOnceOnNetworkError,
    onSuccess: ({ order }) => {
      client.setQueryData(preparationKeys.detail(order.orderId), order);
      void client.invalidateQueries({ queryKey: preparationKeys.lists });
      void client.invalidateQueries({ queryKey: orderKeys.detail(order.orderId) });
      void client.invalidateQueries({ queryKey: orderKeys.openAll });
      void client.invalidateQueries({ queryKey: roomRentalKeys.all }); // BH10 ITEMS_PENDING
    },
    onError: (error, { orderId }) => {
      if (!staleCodes.has(orderErrorCode(error) ?? '')) return;
      void client.invalidateQueries({ queryKey: preparationKeys.detail(orderId) });
      void client.invalidateQueries({ queryKey: preparationKeys.lists });
    },
  });
}
