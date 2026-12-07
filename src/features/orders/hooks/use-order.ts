'use client';

import { useQuery } from '@tanstack/react-query';
import { orderQueryOptions } from '../api/orders.queries';

/** One order by id (a takeaway order in the cart, or the order detail dialog). */
export function useOrder(id: number | null) {
  return useQuery({ ...orderQueryOptions(id ?? 0), enabled: id !== null });
}
