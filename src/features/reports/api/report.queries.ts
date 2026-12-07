import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { accessControlledQuery } from '../../../shared/api/query-access.ts';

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
