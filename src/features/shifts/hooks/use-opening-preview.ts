'use client';

import { useQuery } from '@tanstack/react-query';
import { openingPreviewQueryOptions } from '../api/shifts.queries';

/** The handover for BH01. */
export function useOpeningPreview() {
  return useQuery(openingPreviewQueryOptions());
}
