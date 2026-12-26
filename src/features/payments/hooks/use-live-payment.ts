'use client';

import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { livePaymentSourcesOptions } from '../api/payments-live.queries.ts';

export function useLivePayment(orderId: number, transactionId: number | null, includeReceiptEvidence = false) {
  const session = useQuery(sessionQuery).data;
  const generation = session?.sessionGeneration;
  return useQuery({
    ...livePaymentSourcesOptions(generation ?? '', orderId, transactionId, includeReceiptEvidence),
    enabled: Boolean(orderId > 0 && generation && session?.permissions.includes('sales.manage')),
    refetchInterval: (query) => {
      const state = query.state.data?.qrIntent?.status;
      if (state === 'PENDING' || (transactionId !== null && !state)) {
        return query.state.status === 'error' ? 15_000 : 3_000;
      }
      return transactionId === null ? 5_000 : false;
    },
    refetchIntervalInBackground: true,
  });
}
