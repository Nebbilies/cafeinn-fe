import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/shared/api/api-error.ts';
import { publicEnvironment } from '../src/shared/config/env.ts';
import { exportRevenue, readMetrics, readRevenue } from '../src/features/reports/api/report.api.ts';
import { collectionParams, type CollectionFilterValues } from '../src/features/reports/api/report-filters.ts';
import { revenueSchema } from '../src/features/reports/api/report.schema.ts';
import { periodParams } from '../src/features/reports/report-period.ts';
import { collectionResponse, metricsResponse } from './support/report-responses.ts';

const filters: CollectionFilterValues = {
  from: '2026-12-01T00:00', to: '2026-12-31T23:59', groupBy: 'day',
  method: 'ALL', source: 'ALL', eventId: '', shiftId: '', orderId: '',
};

test('collection filters use backend names and omit all-method and all-source sentinels', () => {
  const defaults = collectionParams(filters)!;
  assert.equal(defaults.get('groupBy'), 'day');
  assert.equal(defaults.has('method'), false);
  assert.equal(defaults.has('source'), false);
  assert.equal(defaults.get('to'), '2027-01-01T00:00:00+07:00');
  const selected = collectionParams({ ...filters, groupBy: 'month', method: 'BANK_TRANSFER', source: 'EVENT_SURCHARGE', eventId: ' 12 ', shiftId: '3', orderId: '41' })!;
  assert.deepEqual(Object.fromEntries(selected), {
    from: '2026-12-01T00:00:00+07:00', to: '2027-01-01T00:00:00+07:00', groupBy: 'month',
    method: 'BANK_TRANSFER', source: 'EVENT_SURCHARGE', eventId: '12', shiftId: '3', orderId: '41',
  });
});

test('invalid or out-of-range report IDs and dates prevent requests', () => {
  for (const key of ['eventId', 'shiftId', 'orderId'] as const) {
    for (const value of ['0', '-1', '1e2', '2.5', '2147483648']) assert.equal(collectionParams({ ...filters, [key]: value }), null);
    assert.ok(collectionParams({ ...filters, [key]: '2147483647' }));
  }
  assert.equal(collectionParams({ ...filters, to: '2028-01-01T00:00' }), null);
});

test('BM27 reads the implemented paginated endpoint with credentials, cancellation and exact money', async context => {
  const payload = structuredClone(collectionResponse);
  payload.summary.collected = '9007199254740993';
  payload.summary.averagePayment = '4503599627370496.50';
  const transport = context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const request = new URL(url, 'http://localhost');
    assert.equal(request.pathname, '/api/v1/collection-refund-reports');
    assert.equal(request.searchParams.get('page'), '2');
    assert.equal(request.searchParams.get('pageSize'), '20');
    assert.equal(init?.credentials, 'include');
    assert.equal(init?.cache, 'no-store');
    return Response.json(payload);
  });
  const signal = new AbortController().signal;
  const params = collectionParams(filters)!;
  params.set('page', '2'); params.set('pageSize', '20');
  const report = await readRevenue(params.toString(), signal);
  assert.equal(transport.mock.calls[0].arguments[1]?.signal, signal);
  assert.equal(report.summary.collected, '9007199254740993');
  assert.equal(report.summary.averagePayment, '4503599627370496.50');
  assert.equal(report.summary.sources[0].source, 'ORDER_ITEMS');
  assert.equal(report.items[1].orderId, 41);
  assert.equal(report.items[1].kind, 'REFUND');
  assert.equal(report.bestSellingItems.items[0].quantity, -1);
  assert.equal(report.bestSellingItems.items[0].salesValue, '-20000');
  assert.equal(report.dataStatus, 'MISSING_DATA');
  assert.equal(report.pagination.totalItems, 22);
});

test('numeric amounts and legacy report shapes are rejected at the API boundary', () => {
  assert.equal(revenueSchema.safeParse({ ...collectionResponse, summary: { ...collectionResponse.summary, collected: 130000 } }).success, false);
  assert.equal(revenueSchema.safeParse({ summary: { totalCollections: 130000 }, refunds: [], topItems: [] }).success, false);
});

test('filtered responses echo query IDs as strings, while movement references remain integers', () => {
  const report = revenueSchema.parse({ ...collectionResponse, filters: { ...collectionResponse.filters, eventId: '12', shiftId: '3', orderId: '41' } });
  assert.equal(report.filters.eventId, '12');
  assert.equal(report.filters.shiftId, '3');
  assert.equal(report.filters.orderId, '41');
  assert.equal(report.items[1].orderId, 41);
});

test('operational metrics retain missing evidence and accept the inclusive last millisecond', async context => {
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const request = new URL(url, 'http://localhost');
    assert.equal(request.pathname, '/api/v1/reports/operational-metrics');
    assert.deepEqual([...request.searchParams.keys()], ['from', 'to']);
    assert.equal(request.searchParams.get('to'), '2026-12-31T23:59:59.999+07:00');
    assert.equal(init?.credentials, 'include');
    return Response.json(metricsResponse);
  });
  const metrics = await readMetrics(periodParams(filters, { inclusiveEnd: true, maxDays: 366 })!.toString(), new AbortController().signal);
  assert.equal(metrics.averagePreparationMinutes, null);
  assert.deepEqual(metrics.issues, metricsResponse.issues);
  assert.equal(metrics.events[0].noShowRate, 0.2);
});

test('CSV export uses the complete filtered scope, omits unsupported parameters and preserves the BOM', async context => {
  const bytes = Buffer.from('\uFEFFkind,amount\r\nCOLLECTION,130000\r\n', 'utf8');
  const selected = collectionParams({ ...filters, source: 'ROOM_RENTAL', shiftId: '3', orderId: '41' })!;
  selected.set('page', '2'); selected.set('pageSize', '20');
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const request = new URL(url, 'http://localhost');
    assert.equal(url.startsWith(publicEnvironment.apiBaseUrl), true);
    assert.equal(request.pathname, '/api/v1/collection-refund-reports/export');
    assert.equal(request.searchParams.has('page'), false);
    assert.equal(request.searchParams.has('pageSize'), false);
    assert.equal(request.searchParams.has('format'), false);
    assert.equal(request.searchParams.get('source'), 'ROOM_RENTAL');
    assert.equal(request.searchParams.get('orderId'), '41');
    assert.equal(init?.credentials, 'include');
    assert.equal(init?.cache, 'no-store');
    assert.equal(new Headers(init?.headers).get('accept'), 'text/csv');
    return new Response(bytes, { headers: { 'content-type': 'text/csv; charset=utf-8' } });
  });
  const blob = await exportRevenue(selected.toString());
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes);
});

for (const [status, code] of [[401, 'SESSION_REQUIRED'], [403, 'FORBIDDEN'], [422, 'COLLECTION_REPORT_TOO_LARGE']] as const) {
  test(`report reads and CSV export retain backend error ${code}`, async context => {
    context.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code, message: 'Internal information' } }, { status }));
    for (const request of [readRevenue('from=a', new AbortController().signal), exportRevenue('from=a')]) {
      await assert.rejects(request, (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, status);
        assert.equal(error.code, code);
        assert.equal(error.message.includes('Internal information'), false);
        return true;
      });
    }
  });
}

test('a successful HTML or JSON response cannot be downloaded as a report CSV', async context => {
  context.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Wrong endpoint' }));
  await assert.rejects(exportRevenue(''), /Invalid CSV response/);
});
