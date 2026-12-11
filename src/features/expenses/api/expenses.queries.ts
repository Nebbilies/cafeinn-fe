import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { isCurrentSession } from '../../auth/api/session-scope.ts';
import { accessControlledQuery, handleAccessError } from '../../../shared/api/query-access.ts';
import { listExpenses, readExpense, writeExpense } from './expenses.api.ts';
import type { ExpenseFilters } from './expenses.schema.ts';

export const expenseScope = (accountId: number) => ['private', 'expenses', accountId] as const;
export const expenseAccessOptions = (accountId: number) => queryOptions({
  queryKey: ['private', 'expense-access', accountId] as const, initialData: false, enabled: false, gcTime: Infinity,
});
export function expenseListOptions(client: QueryClient, accountId: number, filters: ExpenseFilters) {
  return queryOptions({ queryKey: [...expenseScope(accountId), 'list', filters], retry: false,
    queryFn: accessControlledQuery(client, expenseScope(accountId), expenseAccessOptions(accountId).queryKey, signal => listExpenses(filters, signal)) });
}
export function expenseDetailOptions(client: QueryClient, accountId: number, id: number) {
  return queryOptions({ queryKey: [...expenseScope(accountId), 'detail', id], retry: false, gcTime: 0,
    queryFn: accessControlledQuery(client, expenseScope(accountId), expenseAccessOptions(accountId).queryKey, signal => readExpense(id, signal)) });
}
export function expenseWriteOptions(client: QueryClient, accountId: number) {
  return mutationOptions({ mutationFn: writeExpense, retry: false,
    onMutate: () => client.getQueryData(sessionQuery.queryKey)?.sessionGeneration,
    onSuccess: async (expense, _command, generation) => {
      if (!isCurrentSession(client, accountId, generation, 'expenses.manage')) return;
      await Promise.all([
        client.invalidateQueries({ queryKey: [...expenseScope(accountId), 'list'] }),
        client.invalidateQueries({ queryKey: [...expenseScope(accountId), 'detail', expense.id], exact: true }),
        client.invalidateQueries({ queryKey: ['private', 'profit-reports', accountId, 'manage'] }),
        client.invalidateQueries({ queryKey: ['private', 'audit-log', accountId] }),
      ]);
    },
    onError: (error, _command, generation) => {
      if (!isCurrentSession(client, accountId, generation, 'expenses.manage')) return;
      handleAccessError(client, expenseScope(accountId), expenseAccessOptions(accountId).queryKey, error);
    },
  });
}
