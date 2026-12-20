'use client';

import { useQuery } from '@tanstack/react-query';
import { refundRequestQueryOptions } from '../api/refunds.queries';
import { useRefundGeneration } from './use-refund-generation';

/** One request with the actions the signed-in person may take (null: nothing to load). */
export function useRefundRequest(id: number | null) {
  const generation = useRefundGeneration();
  const options = refundRequestQueryOptions(generation, id ?? 0);
  return useQuery({ ...options, enabled: options.enabled !== false && id !== null });
}
