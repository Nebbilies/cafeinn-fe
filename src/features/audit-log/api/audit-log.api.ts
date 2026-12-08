import { requestStaffCsv, requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { auditDetailSchema, auditPageSchema } from './audit-log.schema.ts';

export async function listAuditLogs(params: string, signal: AbortSignal) {
  const url = publicEnvironment.apiBaseUrl + '/audit-logs?' + params;
  return auditPageSchema.parse(await requestStaffJson(url, 'GET', undefined, signal));
}

export async function readAuditLog(id: string, signal: AbortSignal) {
  const url = publicEnvironment.apiBaseUrl + '/audit-logs/' + encodeURIComponent(id);
  return auditDetailSchema.parse(await requestStaffJson(url, 'GET', undefined, signal));
}

export function exportAuditLogs(params: string) {
  const query = new URLSearchParams(params);
  query.delete('page');
  query.delete('pageSize');
  return requestStaffCsv(publicEnvironment.apiBaseUrl + '/audit-logs/export?' + query);
}
