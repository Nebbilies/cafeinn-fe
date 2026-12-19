import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '../src/features/auth/api/auth.api.ts';
import { paymentKeys, sessionScopedMutation } from '../src/features/payments/api/payments.queries.ts';

// PR #15 B7: a collection or receipt request that returns after its session ended must not write
// the payment cache that logout removed. The money operation itself is unaffected.

const staff = (generation: string) => ({ id: 1, fullName: 'Staff', roles: ['CASHIER'], permissions: ['sales.manage'], sessionGeneration: generation });
const summaryKey = paymentKeys.summary(1);

function createClient(context: TestContext) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  context.after(() => client.clear());
  client.setQueryData(sessionQuery.queryKey, staff('first'));
  return client;
}

function startCollection(client: QueryClient) {
  const response = Promise.withResolvers<string>();
  const writes: string[] = [];
  let sent = 0;
  const observer = new MutationObserver(client, sessionScopedMutation(client, {
    mutationFn: () => { sent += 1; return response.promise; },
    onSuccess: (result: string) => { writes.push(`success:${result}`); client.setQueryData(summaryKey, result); },
    onError: () => { writes.push('error'); client.setQueryData(summaryKey, 'refetched'); },
  }));
  const done = observer.mutate({ orderId: 1 }).catch(() => undefined);
  return { response, writes, done, sent: () => sent };
}

test('B7: the same session writes the result of its collection', async (context) => {
  const client = createClient(context);
  const run = startCollection(client);
  run.response.resolve('paid');
  await run.done;
  assert.deepEqual([run.writes, client.getQueryData(summaryKey)], [['success:paid'], 'paid']);
});

test('losing the browser booking marker during collection preserves same-session settlement', async context => {
  const client = createClient(context);
  let marker: string | null = crypto.randomUUID();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: { getItem: () => marker } } });
  context.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  const identity = { ...staff('unused'), sessionId: crypto.randomUUID() };
  context.mock.method(globalThis, 'fetch', async () => Response.json(identity));
  assert.equal((await client.fetchQuery(sessionQuery))?.loginMarker, marker);
  const run = startCollection(client);
  await Promise.resolve();
  marker = null;
  assert.equal((await client.fetchQuery(sessionQuery))?.loginMarker, undefined);
  run.response.resolve('paid');
  await run.done;
  assert.deepEqual(run.writes, ['success:paid']);
});

for (const transition of ['logout', 'login again', 'cache removal'] as const) {
  test(`B7: after ${transition}, a collection that returns writes nothing, but the request was sent`, async (context) => {
    const client = createClient(context);
    const success = startCollection(client);
    const failure = startCollection(client);
    await Promise.resolve();
    if (transition === 'logout') client.setQueryData(sessionQuery.queryKey, null);
    if (transition === 'login again') client.setQueryData(sessionQuery.queryKey, staff('second'));
    client.removeQueries({ queryKey: paymentKeys.all });
    if (transition === 'cache removal') client.removeQueries({ queryKey: ['private'] });
    success.response.resolve('paid');
    failure.response.reject(new Error('network'));
    await Promise.all([success.done, failure.done]);
    assert.deepEqual([success.sent(), failure.sent()], [1, 1]);
    assert.deepEqual([success.writes, failure.writes], [[], []]);
    assert.equal(client.getQueryCache().findAll({ queryKey: paymentKeys.all }).length, 0);
  });
}
