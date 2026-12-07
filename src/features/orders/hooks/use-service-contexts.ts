'use client';

import { useQuery } from '@tanstack/react-query';
import { serviceContextsQueryOptions } from '../api/orders.queries';

/** Tables and rentals in use, fetched while the context dialog is open. */
export function useServiceContexts(enabled: boolean) {
  return useQuery({ ...serviceContextsQueryOptions(), enabled });
}
