import { publicEnvironment } from '../../../shared/config/env.ts';
import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { expenseCancellationSchema, expenseFiltersSchema, expenseInputSchema, expenseListSchema, expensePatchSchema, expenseSchema, type ExpenseFilters, type ExpenseInput } from './expenses.schema.ts';

const base = publicEnvironment.apiBaseUrl + '/expenses';
export function expenseParams(filters: ExpenseFilters) {
  const parsed = expenseFiltersSchema.parse(filters);
  return new URLSearchParams(Object.entries(parsed).filter(([, value]) => value !== '').map(([key, value]) => [key, String(value)]));
}
export async function listExpenses(filters: ExpenseFilters, signal: AbortSignal) {
  return expenseListSchema.parse(await requestStaffJson(base + '?' + expenseParams(filters), 'GET', undefined, signal));
}
export async function readExpense(id: number, signal: AbortSignal) {
  return expenseSchema.parse(await requestStaffJson(base + '/' + id, 'GET', undefined, signal));
}
export type ExpenseCommand = { kind: 'create'; input: ExpenseInput }
  | { kind: 'correct'; id: number; input: ExpenseInput & { revision: number; reason: string } }
  | { kind: 'cancel'; id: number; revision: number; reason: string };
export async function writeExpense(command: ExpenseCommand) {
  const body = command.kind === 'cancel' ? expenseCancellationSchema.parse({ revision: command.revision, reason: command.reason })
    : command.kind === 'create' ? expenseInputSchema.parse(command.input) : expensePatchSchema.parse(command.input);
  const path = command.kind === 'create' ? base : base + '/' + command.id + (command.kind === 'cancel' ? '/cancel' : '');
  return expenseSchema.parse(await requestStaffJson(path, command.kind === 'correct' ? 'PATCH' : 'POST', body));
}
