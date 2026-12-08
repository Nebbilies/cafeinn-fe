import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { accessControlledQuery, handleAccessError } from '../../../shared/api/query-access.ts';

export function auditAccessOptions(accountId: number) {
  return queryOptions({
    queryKey: ['private', 'audit-access', accountId] as const,
    initialData: false,
    enabled: false,
    gcTime: Infinity,
  });
}

export function auditDetailQueryOptions<T>(
  client: QueryClient,
  accountId: number,
  id: string,
  request: (signal: AbortSignal) => Promise<T>,
) {
  return queryOptions({
    queryKey: ['private', 'audit-log', accountId, 'detail', id] as const,
    queryFn: accessControlledQuery(client, ['private', 'audit-log', accountId], auditAccessOptions(accountId).queryKey, request),
  });
}

export function auditExportOptions(client: QueryClient, accountId: number, request: () => Promise<void>) {
  return mutationOptions({
    mutationFn: request,
    onMutate: () => client.getQueryData(sessionQuery.queryKey)?.sessionGeneration,
    onError: (error, _variables, generation) => {
      if (!generation || generation !== client.getQueryData(sessionQuery.queryKey)?.sessionGeneration) return;
      handleAccessError(client, ['private', 'audit-log', accountId], auditAccessOptions(accountId).queryKey, error);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['private', 'audit-log', accountId] }),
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
