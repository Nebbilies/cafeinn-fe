import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { accessControlledQuery } from '../../../shared/api/query-access.ts';

export function auditAccessOptions(accountId: number) {
  return queryOptions({
    queryKey: ['private', 'audit-access', accountId] as const,
    initialData: false,
    enabled: false,
    gcTime: Infinity,
  });
}

export function auditQueryOptions<T>(
  client: QueryClient,
  accountId: number,
  params: string,
  request: (signal: AbortSignal) => Promise<T>,
) {
  return queryOptions({
    queryKey: ['private', 'audit-log', accountId, params] as const,
    queryFn: accessControlledQuery(client, ['private', 'audit-log', accountId], auditAccessOptions(accountId).queryKey, request),
  });
}
