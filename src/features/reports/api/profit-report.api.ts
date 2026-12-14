import { requestStaffCsv, requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { reportPeriodSchema } from '../../../shared/lib/calendar-date.ts';
import { createProfitReportSchema, expensePreviewSchema, profitListSchema, profitReportSchema, revenuePreviewSchema, type ProfitListFilters, type ProfitPeriod, type ProfitReportInput } from './profit-report.schema.ts';

const base = publicEnvironment.apiBaseUrl + '/profit-reports';
export function profitPeriodParams(period: ProfitPeriod) {
  return new URLSearchParams(reportPeriodSchema.parse(period));
}
export async function listProfitReports(filters: ProfitListFilters, signal: AbortSignal) {
  const params = profitPeriodParams({ fromDate: filters.fromDate, toDate: filters.toDate });
  params.set('page', String(filters.page)); params.set('pageSize', String(filters.pageSize));
  if (filters.status) params.set('status', filters.status);
  return profitListSchema.parse(await requestStaffJson(base + '?' + params, 'GET', undefined, signal));
}
export async function readProfitReport(id: number, signal: AbortSignal) {
  return profitReportSchema.parse(await requestStaffJson(base + '/' + id, 'GET', undefined, signal));
}
export async function previewExpenses(period: ProfitPeriod, signal: AbortSignal) {
  return expensePreviewSchema.parse(await requestStaffJson(base + '/expense-summary?' + profitPeriodParams(period), 'GET', undefined, signal));
}
export async function previewRevenue(period: ProfitPeriod, signal: AbortSignal) {
  return revenuePreviewSchema.parse(await requestStaffJson(base + '/revenue-summary?' + profitPeriodParams(period), 'GET', undefined, signal));
}
export type ProfitCommand = { kind: 'create'; input: ProfitReportInput } | { kind: 'check'; id: number };
export async function writeProfitReport(command: ProfitCommand) {
  return profitReportSchema.parse(await requestStaffJson(command.kind === 'create' ? base : base + '/' + command.id + '/check', 'POST',
    command.kind === 'create' ? createProfitReportSchema.parse(command.input) : undefined));
}
export function exportProfitReport(id: number) { return requestStaffCsv(base + '/' + id + '/export'); }
