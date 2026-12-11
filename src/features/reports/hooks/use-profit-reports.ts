import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listProfitReports, previewExpenses, previewRevenue, readProfitReport } from '../api/profit-report.api';
import { profitAccessOptions, profitQueryOptions, profitWriteOptions, type ProfitAccess } from '../api/profit-report.queries';
import { reportPeriodSchema } from '@/shared/lib/calendar-date';
import type { ProfitListFilters, ProfitPeriod } from '../api/profit-report.schema';

function useProfitQuery<T>(id: number, access: ProfitAccess, key: readonly unknown[], request: (signal: AbortSignal) => Promise<T>, enabled = true) {
  const client = useQueryClient();
  const permission = useQuery(profitAccessOptions(id, access));
  const query = useQuery({ ...profitQueryOptions(client, id, access, key, request), enabled: enabled && !permission.data });
  return { ...query, denied: permission.data };
}
export function useProfitHistory(id: number, filters: ProfitListFilters) {
  return useProfitQuery(id, 'read', ['list', filters], signal => listProfitReports(filters, signal), reportPeriodSchema.safeParse({ fromDate: filters.fromDate, toDate: filters.toDate }).success);
}
export function useProfitDetail(id: number, reportId: number | null) {
  return useProfitQuery(id, 'read', ['detail', reportId], signal => readProfitReport(reportId!, signal), reportId !== null);
}
export function useProfitPreview(id: number, period: ProfitPeriod, enabled = true) {
  const expenses = useProfitQuery(id, 'manage', ['expenses', period], signal => previewExpenses(period, signal), enabled);
  const revenue = useProfitQuery(id, 'manage', ['revenue', period], signal => previewRevenue(period, signal), enabled);
  return { expenses, revenue };
}
export function useProfitWrite(id: number) {
  const client = useQueryClient();
  return useMutation(profitWriteOptions(client, id));
}
