import type { QueryClient } from '@tanstack/react-query';
import { sessionQuery } from './auth.api.ts';

export function isCurrentSession(client: QueryClient, accountId: number, generation: string | undefined, permission: string) {
  const current = client.getQueryData(sessionQuery.queryKey);
  return Boolean(generation && current?.id === accountId && current.sessionGeneration === generation
    && current.permissions.includes(permission));
}
