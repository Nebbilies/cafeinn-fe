'use client';

import { useQuery } from '@tanstack/react-query';
import { openOrderQueryOptions } from '../api/orders.queries';
import type { OrderContext } from '../schemas/order.schema';

/** The open order of a table or rental, or null when the next confirmation creates one. */
export function useOpenOrder(context: OrderContext | null) {
  const enabled = context !== null && context.serviceType !== 'TAKEAWAY';
  return useQuery({ ...openOrderQueryOptions(context ?? { serviceType: 'TAKEAWAY' }), enabled });
}
