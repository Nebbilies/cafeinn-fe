import { useQuery, useQueryClient } from '@tanstack/react-query';
import { reportAccessOptions, reportQueryOptions } from '../api/report.queries';

export function useReport<T>(
  accountId: number,
  report: 'revenue' | 'metrics',
  params: string,
  request: (signal: AbortSignal) => Promise<T>,
) {
  const client = useQueryClient();
  const access = useQuery(reportAccessOptions(accountId));
  const query = useQuery({
    ...reportQueryOptions(client, accountId, report, params, request),
    enabled: !access.data,
  });
  return { ...query, denied: access.data };
}
