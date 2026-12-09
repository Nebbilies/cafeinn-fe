'use client';

import { useQuery } from '@tanstack/react-query';
import { currentShiftQueryOptions } from '../api/orders.queries';

/** The open cashier shift, or `{ shift: null }` (R2 gate; the server decides on confirmation). */
export function useCurrentShift() {
  return useQuery(currentShiftQueryOptions());
}
