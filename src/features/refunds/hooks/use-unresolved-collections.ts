'use client';

import { useQuery } from '@tanstack/react-query';
import { unresolvedCollectionsQueryOptions } from '../api/refunds.queries';
import type { UnresolvedCriteria } from '../schemas/refund.schema';
import { useRefundGeneration } from './use-refund-generation';

/** The *Cần đối soát* tab: collections a recheck cannot settle are refunded from here (F20). */
export function useUnresolvedCollections(criteria: UnresolvedCriteria) {
  return useQuery(unresolvedCollectionsQueryOptions(useRefundGeneration(), criteria));
}
