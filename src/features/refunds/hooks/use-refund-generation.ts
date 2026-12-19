'use client';

import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '@/features/auth/api/auth.api';

/** The session generation every refund key carries; undefined while signed out. */
export function useRefundGeneration() {
  return useQuery(sessionQuery).data?.sessionGeneration;
}
