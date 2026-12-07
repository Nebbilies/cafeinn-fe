import { z } from 'zod';
import { requestStaffJson } from '@/shared/api/http-client';
import { publicEnvironment } from '@/shared/config/env';
import { ApiError } from '@/shared/api/api-error';

export async function readReport<T>(path: string, params: string, schema: z.ZodType<T>, signal: AbortSignal) {
  const url = publicEnvironment.apiBaseUrl + path + '?' + params;
  return schema.parse(await requestStaffJson(url, 'GET', undefined, signal));
}

export async function downloadRevenue(params: string, format: 'csv' | 'json') {
  const query = new URLSearchParams(params);
  query.set('format', format);
  const url = publicEnvironment.apiBaseUrl + '/reports/revenue/export?' + query;
  const mediaType = format === 'csv' ? 'text/csv' : 'application/json';
  const response = await fetch(url, { credentials: 'include', cache: 'no-store', headers: { Accept: mediaType } });
  if (response.status === 401 || response.status === 403) throw new ApiError(response.status);
  if (!response.ok || !response.headers.get('content-type')?.includes(mediaType)) throw new Error('Export failed');
  const blob = await response.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'BM27-' + query.get('from')?.slice(0, 10) + '.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
