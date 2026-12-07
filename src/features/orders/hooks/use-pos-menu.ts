'use client';

import { useQuery } from '@tanstack/react-query';
import { posMenuQueryOptions } from '../api/orders.queries';

/** Menu categories and items for the MenuBrowser. */
export function usePosMenu() {
  return useQuery(posMenuQueryOptions());
}
