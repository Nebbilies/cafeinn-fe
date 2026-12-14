'use client';

import { useQuery } from '@tanstack/react-query';
import { orderReceiptQueryOptions } from '../api/payments.queries';

/** The receipt an order already has, or null; reading never issues one (R2). */
export function useOrderReceipt(orderId: number | null) {
  return useQuery({ ...orderReceiptQueryOptions(orderId ?? 0), enabled: orderId !== null });
}
