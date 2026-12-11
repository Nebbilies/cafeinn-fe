'use client';

import { useQuery } from '@tanstack/react-query';
import { paymentQueryOptions } from '../api/payments.queries';

/** One collection; polled while it is a pending QR, also in a background tab (P11, D5). */
export function usePayment(paymentId: number | null) {
  return useQuery({ ...paymentQueryOptions(paymentId ?? 0), enabled: paymentId !== null });
}
