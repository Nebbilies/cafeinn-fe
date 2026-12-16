'use client';

import { useQuery } from '@tanstack/react-query';
import { closingPreviewQueryOptions } from '../api/shifts.queries';

/** The drawer and backlog of the open shift for BH11. */
export function useClosingPreview(shiftId: number) {
  return useQuery(closingPreviewQueryOptions(shiftId));
}
