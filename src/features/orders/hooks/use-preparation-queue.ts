'use client';

import { useQuery } from '@tanstack/react-query';
import { preparationQueueQueryOptions } from '../api/preparation.queries';
import type { PreparationCriteria } from '../schemas/preparation.schema';

/** BH04 queue for a tab, search and location filter. */
export function usePreparationQueue(criteria: PreparationCriteria) {
  return useQuery(preparationQueueQueryOptions(criteria));
}
