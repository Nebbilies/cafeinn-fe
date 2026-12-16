'use client';

import { useQuery } from '@tanstack/react-query';
import { latestClosedShiftQueryOptions } from '../api/shifts.queries';

/** The record BH12 shows while no shift is open. */
export function useLatestClosedShift() {
  return useQuery(latestClosedShiftQueryOptions());
}
