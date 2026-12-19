'use client';

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { paymentKeys, sessionScopedMutation } from '@/features/payments';
import { roomRentalKeys } from '@/features/room-bookings';
import { shiftKeys } from '@/features/shifts';
import { addOrderItems, cancelOrder, cancelOrderItem, placeOrder } from '../api/orders.api';
import { orderCacheEntries, orderErrorCode, orderKeys, staleDataOf } from '../api/orders.queries';
import { preparationKeys } from '../api/preparation.queries';
import type { CancelItemInput, CancelOrderInput, NewOrderLine, Order, OrderContext } from '../schemas/order.schema';

// Order writes change the cart, the context picker, the preparation queue and BH10 ("Tiền món",
// ITEMS_PENDING). Each user action carries one request id, reused by a retry. Refetches are
// started but not awaited, so a mutation settles as soon as the server answered.

function refreshAfterOrder(client: QueryClient, order: Order, context?: OrderContext) {
  // Written before the mutation settles, so the cart never re-enables a line on the old order.
  // The invalidation below cancels any refetch that started earlier and could bring it back.
  for (const [queryKey, value] of orderCacheEntries(order, context)) client.setQueryData(queryKey, value);
  void client.invalidateQueries({ queryKey: orderKeys.openAll });
  void client.invalidateQueries({ queryKey: orderKeys.contexts });
  void client.invalidateQueries({ queryKey: orderKeys.tableOrdersAll });
  void client.invalidateQueries({ queryKey: preparationKeys.all });
  void client.invalidateQueries({ queryKey: roomRentalKeys.all });
  void client.invalidateQueries({ queryKey: shiftKeys.all }); // the backlog (BL-063 S7)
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

export type PlaceOrderInput = { context: OrderContext; lines: NewOrderLine[]; requestId: string };
export type AddOrderItemsInput = { orderId: number; lines: NewOrderLine[]; requestId: string };
/** `context` is the cart's table or room, whose open-order cache gets the returned order. */
export type CancelOrderItemInput = CancelItemInput & { orderId: number; itemId: number; context?: OrderContext };
export type CancelWholeOrderInput = CancelOrderInput & { orderId: number; context?: OrderContext };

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

/**
 * POST /orders/:id/items/:itemId/cancel and POST /orders/:id/cancel (BL-062 X5, X6). No automatic
 * retry and no optimistic update: the dialog keeps its request id for a retry after a lost answer.
 * A cancellation also changes BH05's amount due, so the payment summary is refreshed too.
 */
function cancelMutation<TInput extends { orderId: number; context?: OrderContext }>(client: QueryClient, send: (input: TInput) => Promise<Order>) {
  return sessionScopedMutation(client, {
    mutationFn: send,
    onSuccess: (order: Order, { orderId, context }: TInput) => {
      refreshAfterOrder(client, order, context);
      void client.invalidateQueries({ queryKey: paymentKeys.summary(orderId) });
    },
    onError: (error, { orderId }: TInput) => refreshAfterError(client, error, orderId),
  });
}

export function useCancelOrderItem() {
  const client = useQueryClient();
  return useMutation(cancelMutation(client, ({ orderId, itemId, quantity, reason, requestId }: CancelOrderItemInput) => cancelOrderItem(orderId, itemId, { quantity, reason, requestId })));
}

export function useCancelOrder() {
  const client = useQueryClient();
  return useMutation(cancelMutation(client, ({ orderId, reason, requestId }: CancelWholeOrderInput) => cancelOrder(orderId, { reason, requestId })));
}
