import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { expenseAccessOptions, expenseDetailOptions, expenseListOptions, expenseWriteOptions } from '../api/expenses.queries';
import { expenseFiltersSchema, type ExpenseFilters } from '../api/expenses.schema';

export function useExpenses(accountId: number, filters: ExpenseFilters) {
  const client = useQueryClient();
  const access = useQuery(expenseAccessOptions(accountId));
  const query = useQuery({ ...expenseListOptions(client, accountId, filters), enabled: !access.data && expenseFiltersSchema.safeParse(filters).success });
  return { ...query, denied: access.data };
}
export function useExpenseDetail(accountId: number, id: number) {
  const client = useQueryClient();
  const access = useQuery(expenseAccessOptions(accountId));
  return useQuery({ ...expenseDetailOptions(client, accountId, id), enabled: !access.data });
}
export function useExpenseWrite(accountId: number) {
  const client = useQueryClient();
  return useMutation(expenseWriteOptions(client, accountId));
}
