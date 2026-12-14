import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { isCurrentSession } from '../../auth/api/session-scope.ts';
import { accessControlledQuery, handleAccessError } from '../../../shared/api/query-access.ts';
import { writeProfitReport } from './profit-report.api.ts';

export type ProfitAccess = 'read' | 'manage';
export const profitScope = (id: number, access: ProfitAccess) => ['private', 'profit-reports', id, access] as const;
export const profitAccessOptions = (id: number, access: ProfitAccess) => queryOptions({
  queryKey: ['private', 'profit-access', id, access] as const, enabled: false, initialData: false, gcTime: Infinity,
});
export function profitQueryOptions<T>(client: QueryClient, id: number, access: ProfitAccess, key: readonly unknown[], request: (signal: AbortSignal) => Promise<T>) {
  return queryOptions({ queryKey: [...profitScope(id, access), ...key], retry: false,
    queryFn: accessControlledQuery(client, profitScope(id, access), profitAccessOptions(id, access).queryKey, request) });
}
export function profitWriteOptions(client: QueryClient, id: number) {
  return mutationOptions({ mutationFn: writeProfitReport, retry: false,
    onMutate: () => client.getQueryData(sessionQuery.queryKey)?.sessionGeneration,
    onSuccess: async (report, _command, generation) => {
      if (!isCurrentSession(client, id, generation, 'reports.manage')) return;
      const detailKey = [...profitScope(id, 'read'), 'detail', report.id];
      await client.cancelQueries({ queryKey: detailKey, exact: true });
      if (!isCurrentSession(client, id, generation, 'reports.manage')) return;
      if (!client.getQueryData(profitAccessOptions(id, 'read').queryKey))
        client.setQueryData(detailKey, report);
      await Promise.all([
        client.invalidateQueries({ queryKey: [...profitScope(id, 'read'), 'list'] }),
        client.invalidateQueries({ queryKey: ['private', 'audit-log', id] }),
      ]);
    },
    onError: (error, _command, generation) => {
      if (!isCurrentSession(client, id, generation, 'reports.manage')) return;
      handleAccessError(client, profitScope(id, 'manage'), profitAccessOptions(id, 'manage').queryKey, error);
    },
  });
}
export function profitExportOptions(client: QueryClient, id: number, request: () => Promise<void>) {
  return mutationOptions({ mutationFn: request, retry: false,
    onMutate: () => client.getQueryData(sessionQuery.queryKey)?.sessionGeneration,
    onError: (error, _variables, generation) => {
      if (isCurrentSession(client, id, generation, 'reports.read'))
        handleAccessError(client, profitScope(id, 'read'), profitAccessOptions(id, 'read').queryKey, error);
    },
    onSuccess: (_data, _variables, generation) => {
      if (isCurrentSession(client, id, generation, 'reports.read')) return client.invalidateQueries({ queryKey: ['private', 'audit-log', id] });
    },
  });
}
