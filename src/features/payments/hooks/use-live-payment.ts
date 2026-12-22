'use client';

import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { livePaymentSourcesOptions } from '../api/payments-live.queries.ts';

export function useLivePayment(orderId: number, transactionId: number | null) {
  const session = useQuery(sessionQuery).data;
  const generation = session?.sessionGeneration;
  return useQuery({
    ...livePaymentSourcesOptions(generation ?? '', orderId, transactionId),
    enabled: Boolean(generation && session?.permissions.includes('sales.manage')),
  });
}
