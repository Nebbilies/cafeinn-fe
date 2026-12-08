import assert from 'node:assert/strict';
import test from 'node:test';
import { exportAuditLogs, listAuditLogs, readAuditLog } from '../src/features/audit-log/api/audit-log.api.ts';
import { ApiError } from '../src/shared/api/api-error.ts';
import { auditDetailResponse, auditPageResponse } from './support/report-responses.ts';

test('audit lists accept backend summaries without inline details and preserve exact IDs and pagination', async context => {
  const signal = new AbortController().signal;
  const params = new URLSearchParams({ from: '2026-12-01T00:00:00+07:00', to: '2027-01-01T00:00:00+07:00', employeeId: '1', action: 'ROOM_EXTENDED', entityType: 'RoomRental', entityId: '7', sort: 'oldest', page: '1', pageSize: '20' });
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const request = new URL(url, 'http://localhost');
    assert.equal(request.pathname, '/api/v1/audit-logs');
    assert.equal(request.searchParams.toString(), params.toString());
    assert.equal(init?.credentials, 'include');
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.signal, signal);
    return Response.json(auditPageResponse);
  });
  const page = await listAuditLogs(params.toString(), signal);
  assert.equal(page.items[0].id, '9007199254740993');
  assert.equal(page.items[0].entityId, '7');
  assert.equal('details' in page.items[0], false);
  assert.deepEqual(page.pagination, auditPageResponse.pagination);
});

test('audit details are fetched separately and preserve room fields and verified related references', async context => {
  const signal = new AbortController().signal;
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    assert.equal(new URL(url, 'http://localhost').pathname, '/api/v1/audit-logs/9007199254740993');
    assert.equal(init?.signal, signal);
    assert.equal(init?.credentials, 'include');
    return Response.json(auditDetailResponse);
  });
  const entry = await readAuditLog('9007199254740993', signal);
  assert.deepEqual(entry.details, auditDetailResponse.details);
  assert.deepEqual(entry.related, { orderIds: [31], transactionIds: [120, 135], shiftIds: [1, 2] });
});

test('audit detail supports null details and approved before/after changes', async context => {
  let details: unknown = null;
  context.mock.method(globalThis, 'fetch', async () => Response.json({ ...auditDetailResponse, details }));
  assert.equal((await readAuditLog('1', new AbortController().signal)).details, null);
  details = { before: { status: 'DRAFT' }, after: { status: 'PUBLISHED' } };
  assert.deepEqual((await readAuditLog('1', new AbortController().signal)).details, details);
});

test('audit CSV export sends filters and sort without list pagination or a format parameter', async context => {
  const bytes = Buffer.from('\uFEFFid,action\r\n9007199254740993,ROOM_EXTENDED\r\n', 'utf8');
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const request = new URL(url, 'http://localhost');
    assert.equal(request.pathname, '/api/v1/audit-logs/export');
    assert.deepEqual(Object.fromEntries(request.searchParams), { employeeId: '1', action: 'ROOM_EXTENDED', entityType: 'RoomRental', entityId: '7', sort: 'oldest' });
    assert.equal(init?.credentials, 'include');
    assert.equal(init?.cache, 'no-store');
    assert.equal(new Headers(init?.headers).get('accept'), 'text/csv');
    return new Response(bytes, { headers: { 'content-type': 'text/csv; charset=utf-8' } });
  });
  const blob = await exportAuditLogs('employeeId=1&action=ROOM_EXTENDED&entityType=RoomRental&entityId=7&sort=oldest&page=2&pageSize=20');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes);
});

test('audit detail and export preserve not-found, access and size errors', async context => {
  let status = 404;
  let code = 'AUDIT_LOG_NOT_FOUND';
  context.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code } }, { status }));
  await assert.rejects(readAuditLog('1', new AbortController().signal), { code });
  for ([status, code] of [[401, 'SESSION_REQUIRED'], [403, 'FORBIDDEN'], [422, 'AUDIT_EXPORT_TOO_LARGE']] as [number, string][]) {
    await assert.rejects(exportAuditLogs(''), (error: unknown) => error instanceof ApiError && error.code === code && error.status === status);
  }
});
