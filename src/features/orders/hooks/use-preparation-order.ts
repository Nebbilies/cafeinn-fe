'use client';

import { useQuery } from '@tanstack/react-query';
import { preparationOrderQueryOptions } from '../api/preparation.queries';

/** BH04 detail of the selected order. */
export function usePreparationOrder(orderId: number | null) {
  return useQuery({ ...preparationOrderQueryOptions(orderId ?? 0), enabled: orderId !== null });
}
