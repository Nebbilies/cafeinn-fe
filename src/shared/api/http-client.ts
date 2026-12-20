import { ApiError } from './api-error.ts';

export function requestStaffJson(url: string, method = 'GET', body?: unknown, signal?: AbortSignal) {
  const binary = body instanceof Blob;
  const multipart = body instanceof FormData;
  return requestJson(url, {
    method,
    signal,
    credentials: 'include',
    cache: 'no-store',
    headers: body === undefined || multipart ? undefined : { 'Content-Type': binary ? body.type : 'application/json' },
    body: body === undefined || multipart || binary ? body : JSON.stringify(body),
  });
}

export async function requestJson(url: string, options: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, options);
  await checkResponse(response);
  const body = await response.text();
  return body ? JSON.parse(body) : undefined;
}

export async function requestStaffCsv(url: string): Promise<Blob> {
  const response = await fetch(url, {
    credentials: 'include', cache: 'no-store', headers: { Accept: 'text/csv' },
  });
  await checkResponse(response);
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('text/csv')) throw new Error('Invalid CSV response.');
  // Read bytes as a Blob so the backend's UTF-8 BOM survives the download.
  return response.blob();
}

async function checkResponse(response: Response) {
  if (!response.ok) {
    let data: unknown;
    try { data = await response.json(); } catch { /* Non-JSON errors use the generic code. */ }
    let code: string | undefined;
    let details: unknown;
    if (typeof data === 'object' && data !== null && 'error' in data) {
      const detail = data.error;
      details = detail;
      if (
        typeof detail === 'object' &&
        detail !== null &&
        'code' in detail &&
        typeof detail.code === 'string' &&
        /^[A-Z0-9_]{1,64}$/.test(detail.code)
      ) {
        code = detail.code;
      }
    }
    throw new ApiError(response.status, code, details);
  }
}
