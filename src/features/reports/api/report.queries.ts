import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';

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
    queryFn: async ({ signal }) => {
      try {
        const data = await request(signal);
        // Cancelled requests from before a denial cannot restore access.
        if (!signal.aborted && client.getQueryData(accessKey)) client.setQueryData(accessKey, false);
        return data;
      } catch (error) {
        if (!signal.aborted && error instanceof ApiError && (error.status === 403 || error.code === 'FORBIDDEN')) {
          client.setQueryData(accessKey, true);
          // Removal also cancels in-flight requests and retries for every filter and tab.
          client.removeQueries({ queryKey: ['private', 'reports', accountId] });
        }
        throw error;
      }
    },
  });
}
