import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchPublicMenu } from '../src/features/menu/api/public-menu.api.ts';

test('public menu sends paging and filters without staff credentials', async (context) => {
  const fetcher = context.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    items: [], pagination: { page: 2, pageSize: 10, totalItems: 0, totalPages: 0 }, catalogUpdatedAt: null,
  })));
  const result = await fetchPublicMenu('http://localhost/api/v1', { page: 2, search: 'trà', category: '4' });
  assert.deepEqual(result.items, []);
  const [url, init] = fetcher.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.deepEqual(Object.fromEntries(new URL(url).searchParams), { page: '2', search: 'trà', categoryId: '4' });
  assert.equal(init.credentials, 'omit');
});
