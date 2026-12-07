'use client';

import { useMutation, useMutationState, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { roomRentalKeys } from '@/features/room-bookings';
import { addOrderItems, changeOrderItem, placeOrder } from '../api/orders.api';
import { orderErrorCode, orderKeys, retryOnceOnNetworkError, staleDataOf } from '../api/orders.queries';
import { preparationKeys } from '../api/preparation.queries';
import type { NewOrderLine, Order, OrderContext } from '../schemas/order.schema';

// Order writes change the cart, the context picker, the preparation queue and BH10 ("Tiền món",
// ITEMS_PENDING). Each user action carries one request id, reused by a retry. Refetches are
// started but not awaited, so a mutation settles as soon as the server answered.

function refreshAfterOrder(client: QueryClient, order: Order, context?: OrderContext) {
  client.setQueryData(orderKeys.detail(order.id), order);
  if (context && context.serviceType !== 'TAKEAWAY') client.setQueryData(orderKeys.open(context), order.status === 'OPEN' ? order : null);
  void client.invalidateQueries({ queryKey: orderKeys.openAll });
  void client.invalidateQueries({ queryKey: orderKeys.contexts });
  void client.invalidateQueries({ queryKey: preparationKeys.all });
  void client.invalidateQueries({ queryKey: roomRentalKeys.all });
}

/** The error says some data changed underneath: refetch it before the next try. */
function refreshAfterError(client: QueryClient, error: unknown, orderId?: number) {
  for (const stale of staleDataOf(orderErrorCode(error))) {
    if (stale === 'shift') void client.invalidateQueries({ queryKey: orderKeys.shift });
    if (stale === 'menu') void client.invalidateQueries({ queryKey: orderKeys.menu });
    if (stale === 'contexts') void client.invalidateQueries({ queryKey: orderKeys.contexts });
    if (stale === 'order') {
      if (orderId !== undefined) void client.invalidateQueries({ queryKey: orderKeys.detail(orderId) });
      void client.invalidateQueries({ queryKey: orderKeys.openAll });
    }
  }
}

const changeOrderItemKey = ['orders', 'change-item'] as const;

export type PlaceOrderInput = { context: OrderContext; lines: NewOrderLine[]; requestId: string };
export type AddOrderItemsInput = { orderId: number; lines: NewOrderLine[]; requestId: string };
export type ChangeOrderItemInput = { orderId: number; itemId: number; quantity: number; requestId: string };

/** POST /orders: find or create the context's open order (R3). Not retried automatically. */
export function usePlaceOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: placeOrder,
    onSuccess: ({ order }, { context }) => refreshAfterOrder(client, order, context),
    onError: (error) => refreshAfterError(client, error),
  });
}

/** POST /orders/:id/items: add-on to a known order (takeaway). Not retried automatically. */
export function useAddOrderItems() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, lines, requestId }: AddOrderItemsInput) => addOrderItems(orderId, { lines, requestId }),
    onSuccess: (order) => refreshAfterOrder(client, order),
    onError: (error, { orderId }) => refreshAfterError(client, error, orderId),
  });
}

/** PATCH /orders/:id/items/:itemId (R8a). Retried once after a network error with the same request id. */
export function useChangeOrderItem() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: changeOrderItemKey,
    mutationFn: ({ orderId, itemId, quantity, requestId }: ChangeOrderItemInput) => changeOrderItem(orderId, itemId, { quantity, requestId }),
    retry: retryOnceOnNetworkError,
    onSuccess: (order) => refreshAfterOrder(client, order),
    onError: (error, { orderId }) => refreshAfterError(client, error, orderId),
  });
}

/**
 * Lines with a quantity change in flight. The request carries an absolute quantity, so the line's
 * − and remove stay disabled until the server answered (R8a).
 */
export function usePendingOrderItemIds(orderId: number | null): ReadonlySet<number> {
  const ids = useMutationState({
    filters: { mutationKey: changeOrderItemKey, status: 'pending' },
    select: (mutation) => mutation.state.variables as ChangeOrderItemInput | undefined,
  });
  return new Set(ids.filter((input) => input?.orderId === orderId).map((input) => input!.itemId));
}
