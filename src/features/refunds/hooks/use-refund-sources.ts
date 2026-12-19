'use client';

import { useQuery } from '@tanstack/react-query';
import { refundSourcesQueryOptions } from '../api/refunds.queries';
import { useRefundGeneration } from './use-refund-generation';

/** BH07's sources of a paid order, loaded when the dialog opens (null: nothing to load). */
export function useRefundSources(orderId: number | null) {
  const generation = useRefundGeneration();
  const options = refundSourcesQueryOptions(generation, orderId ?? 0);
  return useQuery({ ...options, enabled: options.enabled !== false && orderId !== null });
}
