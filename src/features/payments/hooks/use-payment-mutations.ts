'use client';

import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { orderKeys, preparationKeys } from '@/features/orders';
import { roomRentalKeys } from '@/features/room-bookings';
import { shiftKeys } from '@/features/shifts';
import { PaymentError } from '../api/payment-error';
import { cancelPayment, payCash, recheckPayment, requestQr, simulateBankEvent } from '../api/payments.api';
import { paymentErrorCode, paymentKeys, paymentStaleData, sessionScopedMutation } from '../api/payments.queries';
import type { BankDemoEvent, Payment, PaymentSummary, QrInstruction } from '../schemas/payment.schema';

// A collection changes the order (cart, order detail, contexts), the preparation queue's payment
// badge and BH10 (ORDER_UNPAID, PAY). No optimistic update: the screen shows what the server
// returned. Each user action carries one request id; collections are never retried automatically.
// Results that return after the session ended write nothing (PR #15 B7, `sessionScopedMutation`).

/** Writes the returned summary and collection, then refetches what they make stale (not awaited). */
export function refreshAfterPayment(client: QueryClient, result: { payment?: Payment; qr?: QrInstruction | null; summary: PaymentSummary }) {
  const orderId = result.summary.order.id;
  client.setQueryData(paymentKeys.summary(orderId), result.summary);
  if (result.payment) client.setQueryData(paymentKeys.payment(result.payment.id), { payment: result.payment, qr: result.qr ?? null, summary: result.summary });
  void client.invalidateQueries({ queryKey: orderKeys.all });
  void client.invalidateQueries({ queryKey: preparationKeys.all });
  void client.invalidateQueries({ queryKey: roomRentalKeys.all });
  void client.invalidateQueries({ queryKey: paymentKeys.receipt(orderId) });
  void client.invalidateQueries({ queryKey: shiftKeys.all }); // the drawer and the backlog (BL-063 S5, S7)
}

/** The error says some data changed underneath: show the server's summary or refetch it. */
function refreshAfterError(client: QueryClient, error: unknown, orderId: number, paymentId?: number) {
  if (error instanceof PaymentError && error.code === 'AMOUNT_CHANGED' && error.summary) {
    client.setQueryData(paymentKeys.summary(orderId), error.summary);
    return;
  }
  for (const stale of paymentStaleData(paymentErrorCode(error))) {
    if (stale === 'summary') void client.invalidateQueries({ queryKey: paymentKeys.summary(orderId) });
    if (stale === 'payment' && paymentId !== undefined) void client.invalidateQueries({ queryKey: paymentKeys.payment(paymentId) });
    if (stale === 'shift') void client.invalidateQueries({ queryKey: orderKeys.shift });
  }
}

export type PayCashInput = { orderId: number; expectedAmount: number; cashReceived: number; requestId: string };
export type RequestQrInput = { orderId: number; expectedAmount: number; requestId: string };
export type PaymentActionInput = { orderId: number; paymentId: number; requestId: string };

/** POST /orders/:id/payments/cash (P4–P7). */
export function usePayCash() {
  const client = useQueryClient();
  return useMutation(sessionScopedMutation(client, {
    mutationFn: ({ orderId, ...body }: PayCashInput) => payCash(orderId, body),
    onSuccess: (result) => refreshAfterPayment(client, result),
    onError: (error, { orderId }) => refreshAfterError(client, error, orderId),
  }));
}

/** POST /orders/:id/payments/qr (P8). */
export function useRequestQr() {
  const client = useQueryClient();
  return useMutation(sessionScopedMutation(client, {
    mutationFn: ({ orderId, ...body }: RequestQrInput) => requestQr(orderId, body),
    onSuccess: (result) => refreshAfterPayment(client, result),
    onError: (error, { orderId }) => refreshAfterError(client, error, orderId),
  }));
}

/** POST /payments/:id/cancel (P12). */
export function useCancelPayment() {
  const client = useQueryClient();
  return useMutation(sessionScopedMutation(client, {
    mutationFn: ({ paymentId, requestId }: PaymentActionInput) => cancelPayment(paymentId, { requestId }),
    onSuccess: (result) => refreshAfterPayment(client, result),
    onError: (error, { orderId, paymentId }) => refreshAfterError(client, error, orderId, paymentId),
  }));
}

/** POST /payments/:id/recheck (P15). */
export function useRecheckPayment() {
  const client = useQueryClient();
  return useMutation(sessionScopedMutation(client, {
    mutationFn: ({ paymentId, requestId }: PaymentActionInput) => recheckPayment(paymentId, { requestId }),
    onSuccess: (result) => refreshAfterPayment(client, result),
    onError: (error, { orderId, paymentId }) => refreshAfterError(client, error, orderId, paymentId),
  }));
}

/** Fixture only (D9): a simulated webhook; BH05 then sees the result as the poll would. */
export function useSimulateBankEvent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, event }: { orderId: number; event: BankDemoEvent }) => simulateBankEvent(orderId, event),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: paymentKeys.all });
      void client.invalidateQueries({ queryKey: orderKeys.all });
      void client.invalidateQueries({ queryKey: shiftKeys.all });
      void client.invalidateQueries({ queryKey: roomRentalKeys.all });
    },
  });
}
