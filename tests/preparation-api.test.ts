import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { preparationClockTime, waitView } from '../src/features/orders/preparation-view.ts';

process.env.NEXT_PUBLIC_LIVE_PREPARATION = 'true';
process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000/api/v1';
const { getPreparationQueue, prepareItems } = await import('../src/features/orders/api/preparation.api.ts');
const { preparationQueueQueryOptions } = await import('../src/features/orders/api/preparation.queries.ts');

test('live BH04 uses staff transport and sends pagination and a stable operation ID', async (context) => {
  const requests: Array<{ url: string; options?: RequestInit }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url, options });
    if (options?.method === 'POST') {
      return Response.json({ error: { code: 'PREPARATION_ALREADY_PROCESSED', message: 'Already prepared.' } }, { status: 409 });
    }
    return Response.json({
      items: [], counts: { pending: 11, prepared: 2 },
      pagination: { page: 2, pageSize: 10, totalItems: 11, totalPages: 2 },
      serverTime: '2026-12-13T08:10:00.000Z',
    });
  });
  const signal = new AbortController().signal;
  const list = await getPreparationQueue({ tab: 'pending', search: ' B01 ', serviceType: 'DINE_IN', page: 2 }, signal);
  assert.equal(list.pagination?.totalItems, 11);
  assert.equal(requests[0].url, 'http://127.0.0.1:4000/api/v1/preparation-queue?tab=pending&page=2&pageSize=10&search=B01&serviceType=DINE_IN');
  assert.equal(requests[0].options?.credentials, 'include');
  assert.equal(requests[0].options?.signal, signal);
  const operationId = '42:046ec427-37d5-49b2-875f-a539c65de062';
  const body = { operationId, lines: [{ orderItemId: 12, quantity: 2 }, { orderItemId: 13, quantity: 1 }] };
  await assert.rejects(prepareItems(42, body), { code: 'PREPARATION_ALREADY_PROCESSED' });
  assert.equal(requests[1].url, 'http://127.0.0.1:4000/api/v1/preparation-queue/42/prepare');
  assert.deepEqual(JSON.parse(String(requests[1].options?.body)), body);
  await assert.rejects(prepareItems(42, { operationId, all: true, throughOrderItemId: 12 }), { code: 'PREPARATION_ALREADY_PROCESSED' });
  assert.deepEqual(JSON.parse(String(requests[2].options?.body)), { operationId, all: true });
});

test('retained BH04 cards keep the clock of their own response while new filters load', async (context) => {
  const serverTime = '2026-12-14T12:00:00.000Z';
  const deviceTime = Date.parse('2026-12-14T12:10:00.000Z');
  const deadlineAt = '2026-12-14T12:05:00.000Z';
  const oldestPendingAt = '2026-12-14T11:50:00.000Z';
  const response = {
    serverTime,
    items: [{
      orderId: 42, code: 'DH042', serviceType: 'DINE_IN', location: 'B01', status: 'OPEN',
      pendingUnits: 1, preparedUnits: 0, oldestPendingAt, deadlineAt,
    }],
    counts: { pending: 1, prepared: 0 },
    pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
  };
  const next = Promise.withResolvers<Response>();
  const clock = context.mock.method(Date, 'now', () => deviceTime);
  context.mock.method(globalThis, 'fetch', (url: string) =>
    new URL(url).searchParams.has('search') ? next.promise : Promise.resolve(Response.json(response)),
  );

  const client = new QueryClient();
  const criteria = { tab: 'pending', search: '', serviceType: null } as const;
  const current = preparationQueueQueryOptions(criteria);
  const changed = preparationQueueQueryOptions({ ...criteria, search: 'B01' });
  await client.fetchQuery(current);
  const observer = new QueryObserver(client, current);
  const unsubscribe = observer.subscribe(() => {});

  try {
    observer.setOptions(changed);
    const retained = observer.getCurrentResult();
    assert.equal(retained.isPlaceholderData, true);
    assert.equal(retained.dataUpdatedAt, 0);
    const data = retained.data;
    assert.ok(data);
    assert.equal(data.receivedAt, deviceTime, 'retained response must keep its original clock anchor');
    const item = data.items[0];
    const isOverdueAt = (now: number) => waitView({
      oldestPendingAt: item.oldestPendingAt,
      deadlineAt: item.deadlineAt,
      now: preparationClockTime(now, data.receivedAt, data.serverTime),
    })?.overdue;
    assert.equal(isOverdueAt(deviceTime), false);
    assert.equal(isOverdueAt(deviceTime + 299_999), false);
    assert.equal(isOverdueAt(deviceTime + 300_000), true);

    const refreshed = client.fetchQuery(changed);
    clock.mock.mockImplementation(() => deviceTime + 300_000);
    next.resolve(Response.json({ ...response, serverTime: deadlineAt }));
    const latest = await refreshed;
    assert.equal(latest.receivedAt, deviceTime + 300_000);
    assert.equal(latest.serverTime, deadlineAt);
  } finally {
    unsubscribe();
    next.resolve(Response.json(response));
    client.clear();
  }
});
