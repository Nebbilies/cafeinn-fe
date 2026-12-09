import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import type { PreparationCriteria } from '../schemas/preparation.schema.ts';
import { getPreparationOrder, getPreparationQueue } from './preparation.api.ts';

export const preparationKeys = {
  all: ['private', 'preparation-queue'] as const,
  lists: ['private', 'preparation-queue', 'list'] as const,
  list: ({ tab, search, serviceType }: PreparationCriteria) => ['private', 'preparation-queue', 'list', { tab, search, serviceType }] as const,
  detail: (orderId: number) => ['private', 'preparation-queue', 'detail', orderId] as const,
};

/** The queue changes with every POS confirmation: refetched while the page is visible. */
export const preparationRefreshMs = 10_000;

export function preparationQueueQueryOptions(criteria: PreparationCriteria) {
  return queryOptions({
    queryKey: preparationKeys.list(criteria),
    queryFn: ({ signal }) => getPreparationQueue(criteria, signal),
    staleTime: 5_000,
    refetchInterval: preparationRefreshMs,
    // Keep the current cards while a new search or tab loads.
    placeholderData: keepPreviousData,
  });
}

export function preparationOrderQueryOptions(orderId: number) {
  return queryOptions({
    queryKey: preparationKeys.detail(orderId),
    queryFn: ({ signal }) => getPreparationOrder(orderId, signal),
    staleTime: 5_000,
    retry: false,
    refetchInterval: preparationRefreshMs,
  });
}
