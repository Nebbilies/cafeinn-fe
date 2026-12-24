import { queryOptions } from '@tanstack/react-query';
import { readLivePaymentSources } from './payments-live.api.ts';

export const livePaymentKeys = {
  all: ['private', 'payments', 'live'] as const,
  session: (generation: string) => ['private', 'payments', 'live', generation] as const,
  sources: (generation: string, orderId: number, transactionId: number | null) =>
    ['private', 'payments', 'live', generation, 'sources', orderId, transactionId] as const,
  orderDetail: (generation: string, orderId: number) =>
    ['private', 'payments', 'live', generation, 'order-detail', orderId] as const,
  reconciliation: (generation: string, page: number, pageSize: number) =>
    ['private', 'payments', 'live', generation, 'reconciliation', page, pageSize] as const,
};

export function livePaymentSourcesOptions(generation: string, orderId: number, transactionId: number | null) {
  return queryOptions({
    queryKey: livePaymentKeys.sources(generation, orderId, transactionId),
    queryFn: ({ signal }) => readLivePaymentSources(orderId, transactionId ?? undefined, signal),
    retry: false,
  });
}
