import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { accessControlledQuery, handleAccessError } from '../../../shared/api/query-access.ts';

export function revenueExportOptions(
  client: QueryClient,
  accountId: number,
  request: (format: 'csv' | 'json') => Promise<void>,
) {
  return mutationOptions({
    mutationFn: request,
    onMutate: () => client.getQueryData(sessionQuery.queryKey)?.sessionGeneration,
    onError: (error, _format, generation) => {
      if (!generation || generation !== client.getQueryData(sessionQuery.queryKey)?.sessionGeneration) return;
      handleAccessError(client, ['private', 'reports', accountId], reportAccessOptions(accountId).queryKey, error);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['private', 'audit-log', accountId] }),
  });
}

export function reportAccessOptions(accountId: number) {
  return queryOptions({
    queryKey: ['private', 'report-access', accountId] as const,
    initialData: false,
    enabled: false,
    gcTime: Infinity,
  });
}

export function reportQueryOptions<T>(
  client: QueryClient,
  accountId: number,
  report: 'revenue' | 'metrics',
  params: string,
  request: (signal: AbortSignal) => Promise<T>,
) {
  const accessKey = reportAccessOptions(accountId).queryKey;
  return queryOptions({
    queryKey: ['private', 'reports', accountId, report, params] as const,
    queryFn: accessControlledQuery(client, ['private', 'reports', accountId], accessKey, request),
  });
}
