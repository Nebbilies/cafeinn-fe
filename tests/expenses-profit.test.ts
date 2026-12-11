import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { expenseParams, listExpenses, writeExpense } from '../src/features/expenses/api/expenses.api.ts';
import { expenseInputSchema, type ExpenseFilters } from '../src/features/expenses/api/expenses.schema.ts';
import { expenseDetailOptions, expenseListOptions, expenseWriteOptions } from '../src/features/expenses/api/expenses.queries.ts';
import { exportProfitReport, listProfitReports, previewExpenses, previewRevenue, profitPeriodParams, readProfitReport, writeProfitReport } from '../src/features/reports/api/profit-report.api.ts';
import { createProfitReportSchema, profitReportSchema } from '../src/features/reports/api/profit-report.schema.ts';
import { profitAccessOptions, profitExportOptions, profitQueryOptions, profitScope, profitWriteOptions } from '../src/features/reports/api/profit-report.queries.ts';
import { sessionQuery } from '../src/features/auth/api/auth.api.ts';
import { ApiError } from '../src/shared/api/api-error.ts';
import { currentBusinessPeriod } from '../src/shared/lib/calendar-date.ts';
import { expenseResponse, savedProfitReport } from './support/profit-responses.ts';

const period = { fromDate: '2026-12-01', toDate: '2026-12-31' };
const input = { sourceCode: ' utility/2026-11 ', category: 'H4' as const, amount: 500_000, allocationEndsOn: '2026-11-30', monthlyStatementReceivedOn: '2026-12-02', allocationBasis: 'November bill', description: 'Electricity' };
const filters: ExpenseFilters = { fromDate: '', toDate: '', category: '', status: 'active', sort: 'occurredOn.desc', page: 2, pageSize: 10 };
const pagination = { page: 2, pageSize: 10, totalItems: 11, totalPages: 2 };

test('expense browsing sends only supported filters, credentials and cancellation signal', async context => {
  const signal = new AbortController().signal;
  context.mock.method(globalThis, 'fetch', async (value: string, init?: RequestInit) => {
    const url = new URL(value, 'http://127.0.0.1');
    assert.equal(url.pathname, '/api/v1/expenses');
    assert.deepEqual(Object.fromEntries(url.searchParams), { fromDate: period.fromDate, toDate: period.toDate, category: 'H4', status: 'all', sort: 'occurredOn.asc', page: '2', pageSize: '10' });
    assert.equal(init?.signal, signal); assert.equal(init?.credentials, 'include');
    return Response.json({ items: [expenseResponse], pagination });
  });
  assert.equal(expenseParams(filters).has('fromDate'), false);
  assert.equal((await listExpenses({ ...filters, ...period, category: 'H4', status: 'all', sort: 'occurredOn.asc' }, signal)).items[0].revision, 1);
  assert.throws(() => expenseParams({ ...filters, fromDate: '2026-02-29' }));
});

test('expense writes preserve allocation evidence, revision and reason and use the cancellation endpoint', async context => {
  const calls: { path: string; method?: string; body: Record<string, unknown> }[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push({ path: new URL(url, 'http://127.0.0.1').pathname, method: init?.method, body: JSON.parse(String(init?.body)) });
    return Response.json(expenseResponse);
  });
  await writeExpense({ kind: 'create', input });
  await writeExpense({ kind: 'correct', id: 1, input: { ...input, revision: 3, reason: 'Correct the statement' } });
  await writeExpense({ kind: 'cancel', id: 1, revision: 4, reason: 'Duplicate allocation' });
  assert.equal(calls[0].body.sourceCode, 'UTILITY/2026-11');
  assert.equal(calls[0].body.occurredOn, undefined);
  assert.equal(calls[1].method, 'PATCH'); assert.equal(calls[1].body.revision, 3);
  assert.equal(calls[2].path, '/api/v1/expenses/1/cancel'); assert.equal(calls[2].method, 'POST');
  assert.deepEqual(calls[2].body, { revision: 4, reason: 'Duplicate allocation' });
  await assert.rejects(writeExpense({ kind: 'cancel', id: 1, revision: 4, reason: ' ' }));
  assert.equal(calls.length, 3);
});

test('expense inputs reject invalid VND, missing COGS basis and non-month-end statements', () => {
  for (const amount of [0, -1, 0.5, 4_294_967_296, Number.NaN]) assert.equal(expenseInputSchema.safeParse({ ...input, amount }).success, false);
  assert.equal(expenseInputSchema.safeParse({ ...input, category: 'F', allocationBasis: null, monthlyStatementReceivedOn: null }).success, false);
  assert.equal(expenseInputSchema.safeParse({ ...input, category: 'H4', allocationBasis: null, monthlyStatementReceivedOn: null }).success, true);
  assert.equal(expenseInputSchema.safeParse({ ...input, allocationEndsOn: '2026-11-29' }).success, false);
  assert.equal(expenseInputSchema.safeParse({ ...input, documentNumber: 'SAME-DOCUMENT' }).success, true);
});

test('profit periods remain inclusive calendar dates and validate leap days without timezone conversion', () => {
  assert.deepEqual(Object.fromEntries(profitPeriodParams({ fromDate: '2024-02-29', toDate: '2024-02-29' })), { fromDate: '2024-02-29', toDate: '2024-02-29' });
  assert.throws(() => profitPeriodParams({ fromDate: '2026-02-29', toDate: '2026-03-01' }));
  assert.throws(() => profitPeriodParams({ fromDate: '0001-01-01', toDate: '2026-03-01' }));
  assert.throws(() => profitPeriodParams({ fromDate: period.toDate, toDate: period.fromDate }));
  assert.deepEqual(currentBusinessPeriod(new Date('2026-11-30T17:00:00Z')), { fromDate: '2026-12-01', toDate: '2026-12-01' });
});

test('saved report DTOs retain signed totals, nulls, evidence and unrounded margins', () => {
  assert.equal(profitReportSchema.parse(savedProfitReport('missing', 2)).lines.find(line => line.code === 'F')?.amount, null);
  assert.equal(profitReportSchema.parse(savedProfitReport('zero', 3)).totals.J, null);
  assert.equal(profitReportSchema.parse(savedProfitReport('loss', 4)).totals.I, -50_000);
  const lossCogs = savedProfitReport('loss', 4).lines.find(line => line.code === 'F')!;
  assert.equal(lossCogs.amount, 147_000); assert.equal(lossCogs.expenseEvidence?.entries[0].amount, lossCogs.amount);
  const missingCogs = savedProfitReport('missing', 2).lines.find(line => line.code === 'F')!;
  assert.equal(missingCogs.amount, null); assert.equal(missingCogs.expenseEvidence?.entries[0].amount, 40_000);
  assert.equal(profitReportSchema.parse(savedProfitReport()).totals.J, 39.310344827586206);
  const invalid = savedProfitReport(); invalid.lines[0].amount = '1000' as unknown as number;
  assert.equal(profitReportSchema.safeParse(invalid).success, false);
  assert.equal(profitReportSchema.safeParse({ ...savedProfitReport(), lines: Array(10).fill(savedProfitReport().lines[0]) }).success, false);
});

test('report reads and previews use backend paths and exact summary DTO names', async context => {
  const codes = ['F', 'H1', 'H2', 'H3', 'H4', 'H5'];
  const signal = new AbortController().signal;
  context.mock.method(globalThis, 'fetch', async (value: string, init?: RequestInit) => {
    const url = new URL(value, 'http://127.0.0.1'); assert.equal(init?.signal, signal);
    const line = (code: string) => ({ code, recordedAmount: 0, entryCount: 0, digest: 'a'.repeat(64), canConfirm: true });
    if (url.pathname.endsWith('/expense-summary')) return Response.json({ ...period, categories: codes.map(line) });
    if (url.pathname.endsWith('/revenue-summary')) return Response.json({ ...period, lines: ['A', 'B', 'C', 'D'].map(code => ({ ...line(code), issues: [] })) });
    if (url.pathname.endsWith('/1')) return Response.json(savedProfitReport());
    assert.deepEqual(Object.fromEntries(url.searchParams), { ...period, page: '2', pageSize: '10', status: 'CHECKED' });
    return Response.json({ items: [savedProfitReport()], pagination });
  });
  const [expenses, revenue] = await Promise.all([previewExpenses(period, signal), previewRevenue(period, signal)]);
  assert.equal(expenses.categories.length, 6); assert.equal(revenue.lines.length, 4);
  assert.equal((await readProfitReport(1, signal)).createdById, 1);
  assert.equal((await listProfitReports({ ...period, page: 2, pageSize: 10, status: 'CHECKED' }, signal)).pagination.totalPages, 2);
});

test('report creation confirms exact digests and notes and never sends the old zero or line-patch contract', async context => {
  const body = { ...period, expenseConfirmations: [{ code: 'F' as const, digest: 'a'.repeat(64), note: 'Verified invoice coverage' }], revenueConfirmations: [] };
  const calls: { path: string; method?: string; body?: string }[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push({ path: new URL(url, 'http://127.0.0.1').pathname, method: init?.method, body: init?.body as string }); return Response.json(savedProfitReport());
  });
  await writeProfitReport({ kind: 'create', input: body });
  await writeProfitReport({ kind: 'check', id: 1 });
  assert.deepEqual(JSON.parse(calls[0].body!), body);
  assert.equal(calls[1].path, '/api/v1/profit-reports/1/check'); assert.equal(calls[1].method, 'POST'); assert.equal(calls[1].body, undefined);
  assert.equal(createProfitReportSchema.safeParse({ ...period, confirmedZeroCodes: ['F'] }).success, false);
  assert.equal(createProfitReportSchema.safeParse({ ...body, expenseConfirmations: [...body.expenseConfirmations, ...body.expenseConfirmations] }).success, false);
  assert.equal(createProfitReportSchema.safeParse({ ...body, expenseConfirmations: [{ ...body.expenseConfirmations[0], note: ' ' }] }).success, false);
});

test('BM28 CSV exports a selected saved version with credentials and rejects an HTML response', async context => {
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    assert.equal(new URL(url, 'http://127.0.0.1').pathname, '/api/v1/profit-reports/3/export'); assert.equal(init?.credentials, 'include');
    return new Response('line,amount\r\nF,0\r\n', { headers: { 'content-type': 'text/csv' } });
  });
  assert.match(await (await exportProfitReport(3)).text(), /F,0/);
  context.mock.method(globalThis, 'fetch', async () => new Response('<html/>', { headers: { 'content-type': 'text/html' } }));
  await assert.rejects(exportProfitReport(3), /Invalid CSV response/);
});

test('manage denial evicts previews while preserving readable saved reports; read denial evicts snapshots', async context => {
  const client = new QueryClient(); context.after(() => client.clear());
  const savedKey = [...profitScope(1, 'read'), 'detail', 1]; client.setQueryData(savedKey, savedProfitReport());
  const denied = profitQueryOptions<{ categories: unknown[] }>(client, 1, 'manage', ['expenses', period], async () => { throw new ApiError(403, 'FORBIDDEN'); });
  client.setQueryData(denied.queryKey, { categories: [] });
  assert.ok(client.getQueryData(denied.queryKey));
  await assert.rejects(client.fetchQuery(denied));
  assert.equal(client.getQueryData(profitAccessOptions(1, 'manage').queryKey), true);
  assert.equal(client.getQueryData(denied.queryKey), undefined);
  assert.ok(client.getQueryData(savedKey));
  await assert.rejects(client.fetchQuery(profitQueryOptions(client, 1, 'read', ['list'], async () => { throw new ApiError(403, 'FORBIDDEN'); })));
  assert.equal(client.getQueryData(savedKey), undefined);
});

test('late mutations and export failures from a previous login cannot restore or deny current private data', async context => {
  const client = new QueryClient(); context.after(() => client.clear());
  const identity = { id: 1, fullName: 'Staff', roles: [], permissions: ['reports.read', 'reports.manage', 'expenses.manage'], sessionGeneration: 'first' };
  client.setQueryData(sessionQuery.queryKey, identity);
  const started = Promise.withResolvers<void>(); const response = Promise.withResolvers<Response>();
  context.mock.method(globalThis, 'fetch', () => { started.resolve(); return response.promise; });
  const mutation = client.getMutationCache().build(client, profitWriteOptions(client, 1));
  const pending = mutation.execute({ kind: 'check', id: 1 }); await started.promise;
  client.removeQueries({ queryKey: ['private'] }); client.setQueryData<typeof identity>(sessionQuery.queryKey, { ...identity, sessionGeneration: 'second' });
  response.resolve(Response.json(savedProfitReport())); await pending;
  assert.equal(client.getQueryData([...profitScope(1, 'read'), 'detail', 1]), undefined);
  const exportStarted = Promise.withResolvers<void>(); const exportDone = Promise.withResolvers<void>();
  const exported = client.getMutationCache().build(client, profitExportOptions(client, 1, async () => { exportStarted.resolve(); await exportDone.promise; throw new ApiError(403, 'FORBIDDEN'); })).execute(undefined);
  await exportStarted.promise; client.setQueryData<typeof identity>(sessionQuery.queryKey, { ...identity, sessionGeneration: 'third' }); exportDone.resolve(); await assert.rejects(exported);
  assert.notEqual(client.getQueryData(profitAccessOptions(1, 'read').queryKey), true);
});

test('expense writes from a previous login leave the new login cache valid; current writes invalidate the affected data', async context => {
  const client = new QueryClient(); context.after(() => client.clear());
  const identity = { id: 1, fullName: 'Staff', roles: [], permissions: ['expenses.manage'], sessionGeneration: 'first' };
  client.setQueryData(sessionQuery.queryKey, identity);
  const started = Promise.withResolvers<void>(); const response = Promise.withResolvers<Response>();
  context.mock.method(globalThis, 'fetch', () => { started.resolve(); return response.promise; });
  const pending = client.getMutationCache().build(client, expenseWriteOptions(client, 1)).execute({ kind: 'create', input });
  await started.promise;
  client.removeQueries({ queryKey: ['private'] }); client.setQueryData<typeof identity>(sessionQuery.queryKey, { ...identity, sessionGeneration: 'second' });
  const listKey = expenseListOptions(client, 1, filters).queryKey;
  const detailKey = expenseDetailOptions(client, 1, expenseResponse.id).queryKey;
  const otherDetailKey = expenseDetailOptions(client, 1, expenseResponse.id + 1).queryKey;
  const currentList = { items: [{ ...expenseResponse, amount: 700_000 }], pagination };
  client.setQueryData(listKey, currentList); client.setQueryData(detailKey, currentList.items[0]); client.setQueryData(otherDetailKey, { ...expenseResponse, id: expenseResponse.id + 1 });
  response.resolve(Response.json(expenseResponse)); await pending;
  assert.deepEqual(client.getQueryData(listKey), currentList);
  assert.deepEqual(client.getQueryData(detailKey), currentList.items[0]);
  assert.equal(client.getQueryState(listKey)?.isInvalidated, false); assert.equal(client.getQueryState(detailKey)?.isInvalidated, false);
  context.mock.method(globalThis, 'fetch', async () => Response.json(expenseResponse));
  await client.getMutationCache().build(client, expenseWriteOptions(client, 1)).execute({ kind: 'create', input });
  assert.equal(client.getQueryState(listKey)?.isInvalidated, true); assert.equal(client.getQueryState(detailKey)?.isInvalidated, true);
  assert.equal(client.getQueryState(otherDetailKey)?.isInvalidated, false);
});

test('checking a report cancels an older detail read and preserves the checked snapshot and invalidations', async context => {
  const client = new QueryClient(); context.after(() => client.clear());
  const identity = { id: 1, fullName: 'Staff', roles: [], permissions: ['reports.manage'], sessionGeneration: 'first' };
  client.setQueryData(sessionQuery.queryKey, identity);
  const provisional = savedProfitReport('complete', 2);
  const checked = { ...provisional, status: 'CHECKED' as const, reviewerId: 1, checkedAt: '2026-12-06T04:00:00.000Z' };
  const response = Promise.withResolvers<typeof provisional>(); let readSignal: AbortSignal | undefined;
  const detail = profitQueryOptions(client, 1, 'read', ['detail', 2], signal => { readSignal = signal; return response.promise; });
  client.setQueryData(detail.queryKey, provisional);
  const historyKey = [...profitScope(1, 'read'), 'list', period]; const auditKey = ['private', 'audit-log', 1];
  client.setQueryData(historyKey, { items: [provisional], pagination }); client.setQueryData(auditKey, []);
  const pending = client.fetchQuery(detail);
  context.mock.method(globalThis, 'fetch', async () => Response.json(checked));
  await client.getMutationCache().build(client, profitWriteOptions(client, 1)).execute({ kind: 'check', id: 2 });
  assert.equal(readSignal?.aborted, true);
  response.resolve(provisional); await pending;
  assert.deepEqual(client.getQueryData(detail.queryKey), profitReportSchema.parse(checked));
  assert.equal(client.getQueryState(historyKey)?.isInvalidated, true); assert.equal(client.getQueryState(auditKey)?.isInvalidated, true);
});

test('a login change while canceling a report read prevents seeding or invalidating the new login cache', async context => {
  const client = new QueryClient(); context.after(() => client.clear());
  const identity = { id: 1, fullName: 'Staff', roles: [], permissions: ['reports.manage'], sessionGeneration: 'first' };
  client.setQueryData(sessionQuery.queryKey, identity);
  const canceling = Promise.withResolvers<void>(); const resume = Promise.withResolvers<void>();
  const cancelQueries = client.cancelQueries.bind(client);
  context.mock.method(client, 'cancelQueries', async (...args: Parameters<typeof cancelQueries>) => { await cancelQueries(...args); canceling.resolve(); await resume.promise; });
  context.mock.method(globalThis, 'fetch', async () => Response.json(savedProfitReport()));
  const pending = client.getMutationCache().build(client, profitWriteOptions(client, 1)).execute({ kind: 'check', id: 1 });
  await canceling.promise;
  client.removeQueries({ queryKey: ['private'] }); client.setQueryData<typeof identity>(sessionQuery.queryKey, { ...identity, sessionGeneration: 'second' });
  const historyKey = [...profitScope(1, 'read'), 'list', period];
  client.setQueryData(historyKey, { items: [savedProfitReport()], pagination });
  resume.resolve(); await pending;
  assert.equal(client.getQueryData([...profitScope(1, 'read'), 'detail', 1]), undefined);
  assert.equal(client.getQueryState(historyKey)?.isInvalidated, false);
});

test('expense and profit translations have matching keys and interpolation parameters in vi and en', () => {
  function leaves(tree: Record<string, unknown>, prefix = ''): Record<string, string> {
    return Object.fromEntries(Object.entries(tree).flatMap(([key, value]) => typeof value === 'string' ? [[prefix + key, value]] : Object.entries(leaves(value as Record<string, unknown>, prefix + key + '.'))));
  }
  for (const namespace of ['expenses', 'profit']) {
    const load = (locale: string) => leaves(JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${locale}/${namespace}.json`, import.meta.url), 'utf8')));
    const en = load('en'); const vi = load('vi'); assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en)) assert.deepEqual(vi[key].match(/{{\w+}}/g), en[key].match(/{{\w+}}/g), key);
  }
});
