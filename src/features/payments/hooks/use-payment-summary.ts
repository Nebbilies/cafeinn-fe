'use client';

import { useQuery } from '@tanstack/react-query';
import { paymentSummaryQueryOptions } from '../api/payments.queries';

/** BH05 summary of one order (P1, P2); refreshed while the page is visible. */
export function usePaymentSummary(orderId: number | null) {
  return useQuery({ ...paymentSummaryQueryOptions(orderId ?? 0), enabled: orderId !== null });
}
