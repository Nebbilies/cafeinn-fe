import { queryOptions } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import { paymentFixturePolicy } from '../fixtures/payment.fixture.ts';
import type { Payment } from '../schemas/payment.schema.ts';
import { getOrderReceipt, getPayment, getPaymentSummary } from './payments.api.ts';

export const paymentKeys = {
  all: ['private', 'payments'] as const,
  summary: (orderId: number) => ['private', 'payments', 'summary', orderId] as const,
  payment: (paymentId: number) => ['private', 'payments', 'detail', paymentId] as const,
  receipt: (orderId: number) => ['private', 'payments', 'receipt', orderId] as const,
};

/** Items may change from another device while BH05 is open (P4 also catches it on confirmation). */
export const summaryRefreshMs = 10_000;

/** P11/D5: a pending QR is polled every 3 s; anything else is final. */
export function paymentPollInterval(payment: Pick<Payment, 'status'> | undefined): number | false {
  return payment?.status === 'PENDING' ? paymentFixturePolicy.pollIntervalMs : false;
}

export function paymentSummaryQueryOptions(orderId: number) {
  return queryOptions({
    queryKey: paymentKeys.summary(orderId),
    queryFn: ({ signal }) => getPaymentSummary(orderId, signal),
    staleTime: 0,
    retry: false,
    refetchInterval: summaryRefreshMs,
  });
}

/**
 * D5: polled while pending, also when the tab is hidden, because the customer display gets its
 * snapshots from this tab. Polling ends when BH05 unmounts (no observer) or the status is final.
 */
export function paymentQueryOptions(paymentId: number) {
  return queryOptions({
    queryKey: paymentKeys.payment(paymentId),
    queryFn: ({ signal }) => getPayment(paymentId, signal),
    staleTime: 0,
    retry: false,
    refetchInterval: (query) => paymentPollInterval(query.state.data?.payment),
    refetchIntervalInBackground: true,
  });
}

/** A receipt never changes once issued. */
export function orderReceiptQueryOptions(orderId: number) {
  return queryOptions({ queryKey: paymentKeys.receipt(orderId), queryFn: ({ signal }) => getOrderReceipt(orderId, signal), staleTime: 60_000, retry: false });
}

const knownErrorCodes = new Set([
  'SHIFT_NOT_OPEN', 'ORDER_NOT_FOUND', 'ORDER_ALREADY_PAID', 'ORDER_CANCELLED', 'NOTHING_TO_COLLECT', 'PAYMENT_PENDING',
  'PAYMENT_NEEDS_RECONCILIATION', 'AMOUNT_CHANGED', 'CASH_INSUFFICIENT', 'PAYMENT_PROVIDER_NOT_CONFIGURED', 'PAYMENT_NOT_FOUND',
  'PAYMENT_ALREADY_SETTLED', 'PAYMENT_NOT_RECHECKABLE', 'RECEIPT_NOT_ALLOWED', 'RECEIPT_NOT_FOUND', 'PRINT_NOT_RECORDED',
  'EMAIL_DELIVERY_FAILED', 'INVALID_EMAIL', 'VALIDATION_ERROR', 'FORBIDDEN',
]);

/** Every error code that has its own message (the i18n test checks both languages). */
export const paymentErrorCodes: readonly string[] = [...knownErrorCodes];

export function paymentErrorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

/** Key in the `payments` namespace for a payment or receipt error; unknown codes get the generic text. */
export function paymentErrorKey(error: unknown): string {
  const code = paymentErrorCode(error);
  return code && knownErrorCodes.has(code) ? `apiErrors.${code}` : 'apiErrors.generic';
}

/** Data that an error code says is out of date, refetched before the next try. */
export function paymentStaleData(code: string | null): Array<'summary' | 'payment' | 'shift'> {
  switch (code) {
    case 'SHIFT_NOT_OPEN': return ['summary', 'shift'];
    case 'PAYMENT_PENDING':
    case 'PAYMENT_NEEDS_RECONCILIATION':
    case 'ORDER_ALREADY_PAID':
    case 'ORDER_CANCELLED':
    case 'NOTHING_TO_COLLECT':
    case 'PAYMENT_ALREADY_SETTLED':
    case 'PAYMENT_NOT_RECHECKABLE': return ['summary', 'payment'];
    default: return [];
  }
}

/** Only receipt channels retry, once, after a network error: a reprint is harmless (R2). */
export const retryReceiptOnce = (failureCount: number, error: unknown) => failureCount < 1 && !(error instanceof ApiError);
