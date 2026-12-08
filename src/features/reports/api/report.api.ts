import { requestStaffCsv, requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { metricsSchema, revenueSchema } from './report.schema.ts';

export async function readRevenue(params: string, signal: AbortSignal) {
  const url = publicEnvironment.apiBaseUrl + '/collection-refund-reports?' + params;
  return revenueSchema.parse(await requestStaffJson(url, 'GET', undefined, signal));
}

export async function readMetrics(params: string, signal: AbortSignal) {
  const url = publicEnvironment.apiBaseUrl + '/reports/operational-metrics?' + params;
  return metricsSchema.parse(await requestStaffJson(url, 'GET', undefined, signal));
}

export function exportRevenue(params: string) {
  const query = new URLSearchParams(params);
  query.delete('page');
  query.delete('pageSize');
  return requestStaffCsv(publicEnvironment.apiBaseUrl + '/collection-refund-reports/export?' + query);
}
