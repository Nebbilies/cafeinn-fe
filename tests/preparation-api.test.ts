import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NEXT_PUBLIC_LIVE_PREPARATION = 'true';
process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000/api/v1';
const { getPreparationQueue, prepareItems } = await import('../src/features/orders/api/preparation.api.ts');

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
  const body = { operationId: '42:046ec427-37d5-49b2-875f-a539c65de062', all: true } as const;
  await assert.rejects(prepareItems(42, body), { code: 'PREPARATION_ALREADY_PROCESSED' });
  assert.equal(requests[1].url, 'http://127.0.0.1:4000/api/v1/preparation-queue/42/prepare');
  assert.deepEqual(JSON.parse(String(requests[1].options?.body)), body);
});
