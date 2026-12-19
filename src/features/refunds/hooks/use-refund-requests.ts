'use client';

import { useQuery } from '@tanstack/react-query';
import { refundListQueryOptions } from '../api/refunds.queries';
import type { RefundListCriteria } from '../schemas/refund.schema';
import { useRefundGeneration } from './use-refund-generation';

/** AD05 (`approve`) or the sales list (`sales`), one page. */
export function useRefundRequests(criteria: RefundListCriteria) {
  return useQuery(refundListQueryOptions(useRefundGeneration(), criteria));
}
