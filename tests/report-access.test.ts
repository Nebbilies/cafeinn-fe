import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { ApiError } from '../src/shared/api/api-error.ts';
import { handleAccessError } from '../src/shared/api/query-access.ts';
import { reportAccessOptions, reportQueryOptions } from '../src/features/reports/api/report.queries.ts';

function createClient(context: TestContext) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  context.after(() => client.clear());
  return client;
}

for (const status of [401, 403]) {
  test(`export ${status} clears the account's cached reports and cancels pending refreshes`, async context => {
    const client = createClient(context);
    const scope = ['private', 'reports', 1];
    const accessKey = reportAccessOptions(1).queryKey;
    for (const report of ['revenue', 'metrics']) {
      for (const filter of ['first', 'second']) {
        client.setQueryData([...scope, report, filter], { amount: 100 });
      }
    }
    const otherAccount = ['private', 'reports', 2, 'revenue', 'first'];
    const audit = ['private', 'audit-log', 1];
    client.setQueryData(otherAccount, { amount: 200 });
    client.setQueryData(audit, ['audit entry']);
    const pending = Promise.withResolvers<{ amount: number }>();
    let refreshSignal: AbortSignal | undefined;
    const refresh = client.fetchQuery(reportQueryOptions(client, 1, 'metrics', 'pending', signal => {
      refreshSignal = signal;
      return pending.promise;
    }));
    const cancelled = assert.rejects(refresh);

    handleAccessError(client, scope, accessKey, new ApiError(status));
    assert.equal(client.getQueryData(accessKey), true);
    assert.equal(client.getQueryCache().findAll({ queryKey: scope }).length, 0);
    assert.equal(refreshSignal?.aborted, true);
    assert.deepEqual(client.getQueryData(otherAccount), { amount: 200 });
    assert.deepEqual(client.getQueryData(audit), ['audit entry']);
    await cancelled;
    pending.resolve({ amount: 100 });
    await pending.promise;
    assert.equal(client.getQueryData(accessKey), true);
    assert.equal(client.getQueryCache().findAll({ queryKey: scope }).length, 0);
  });
}

test('ordinary export failures do not deny access or remove cached reports', context => {
  const client = createClient(context);
  const key = ['private', 'reports', 1, 'revenue', 'first'];
  const accessKey = reportAccessOptions(1).queryKey;
  client.setQueryData(key, { amount: 100 });
  for (const error of [new ApiError(503), new Error('Export failed'), new TypeError('Failed to fetch')]) {
    handleAccessError(client, ['private', 'reports', 1], accessKey, error);
    assert.deepEqual(client.getQueryData(key), { amount: 100 });
    assert.notEqual(client.getQueryData(accessKey), true);
  }
});

for (const report of ['revenue', 'metrics'] as const) {
  test(`${report} repeated denial leaves the mounted retry idle and can recover`, async context => {
    const client = createClient(context);
    const accessKey = reportAccessOptions(1).queryKey;
    client.setQueryData(accessKey, true);
    let denied = true;
    let attempts = 0;
    const signals: AbortSignal[] = [];
    const observer = new QueryObserver(client, {
      ...reportQueryOptions(client, 1, report, 'first', async signal => {
        attempts++;
        signals.push(signal);
        if (denied) throw new ApiError(403);
        return { amount: 100 };
      }),
      enabled: false,
      retry: 3,
    });
    const unsubscribe = observer.subscribe(() => {});
    context.after(unsubscribe);

    for (let attempt = 1; attempt <= 3; attempt++) {
      const pending = observer.refetch();
      assert.equal(observer.getCurrentResult().isFetching, true);
      const result = await pending;
      assert.equal(result.fetchStatus, 'idle');
      assert.equal(observer.getCurrentResult().isFetching, false);
      assert.equal(attempts, attempt);
      assert.equal(signals[attempt - 1]?.aborted, true);
      assert.equal(client.getQueryData(accessKey), true);
      assert.equal(client.getQueryCache().findAll({ queryKey: ['private', 'reports', 1] }).length, 0);
    }

    denied = false;
    const recovered = await observer.refetch();
    assert.deepEqual(recovered.data, { amount: 100 });
    assert.equal(recovered.fetchStatus, 'idle');
    assert.equal(client.getQueryData(accessKey), false);
    assert.equal(attempts, 4);
  });

  for (const error of [new ApiError(401), new ApiError(403), new ApiError(400, 'UNAUTHENTICATED'), new ApiError(400, 'FORBIDDEN')]) {
    test(`${report} denial (${error.status}/${error.code}) removes only that account's report cache`, async context => {
      const client = createClient(context);
      for (const kind of ['revenue', 'metrics']) {
        for (const filter of ['first', 'second']) {
          client.setQueryData(['private', 'reports', 1, kind, filter], { amount: 100 });
        }
      }
      const otherAccount = ['private', 'reports', 2, 'revenue', 'first'];
      const audit = ['private', 'audit-log', 1];
      client.setQueryData(otherAccount, { amount: 200 });
      client.setQueryData(audit, ['audit entry']);

      await assert.rejects(client.fetchQuery(reportQueryOptions(client, 1, report, 'first', async () => { throw error; })));

      assert.equal(client.getQueryData(reportAccessOptions(1).queryKey), true);
      assert.equal(client.getQueryCache().findAll({ queryKey: ['private', 'reports', 1] }).length, 0);
      assert.deepEqual(client.getQueryData(otherAccount), { amount: 200 });
      assert.deepEqual(client.getQueryData(audit), ['audit entry']);
      assert.equal(client.getQueryData(reportAccessOptions(2).queryKey), undefined);
    });
  }
}

test('denial cancels pending reports and retries; a late success cannot restore access', async context => {
  const client = createClient(context);
  const pending = Promise.withResolvers<{ amount: number }>();
  let oldSignal: AbortSignal | undefined;
  const oldRequest = client.fetchQuery(reportQueryOptions(client, 1, 'metrics', 'old', signal => {
    oldSignal = signal;
    return pending.promise;
  }));
  const oldCancelled = assert.rejects(oldRequest);
  let attempts = 0;
  const retrying = client.fetchQuery({
    ...reportQueryOptions(client, 1, 'revenue', 'retrying', async () => {
      attempts++;
      throw new ApiError(503);
    }),
    retry: 3,
    retryDelay: 60_000,
  });
  const retryCancelled = assert.rejects(retrying);
  await Promise.resolve();

  await assert.rejects(client.fetchQuery(reportQueryOptions(client, 1, 'revenue', 'new', async () => { throw new ApiError(403); })));
  await Promise.all([oldCancelled, retryCancelled]);
  assert.equal(oldSignal?.aborted, true);
  pending.resolve({ amount: 100 });
  await pending.promise;

  assert.equal(attempts, 1);
  assert.equal(client.getQueryData(reportAccessOptions(1).queryKey), true);
  assert.equal(client.getQueryCache().findAll({ queryKey: ['private', 'reports', 1] }).length, 0);
});

test('denial survives filter changes, remounts, pending verification and non-403 failures until a fresh success', async context => {
  const client = createClient(context);
  const accessOptions = reportAccessOptions(1);
  let observer = new QueryObserver(client, accessOptions);
  let unsubscribe = observer.subscribe(() => {});
  await assert.rejects(client.fetchQuery(reportQueryOptions(client, 1, 'revenue', 'first', async () => { throw new ApiError(403); })));
  assert.equal(observer.getCurrentResult().data, true);
  unsubscribe();
  observer = new QueryObserver(client, accessOptions);
  unsubscribe = observer.subscribe(() => {});
  context.after(() => unsubscribe());
  assert.equal(observer.getCurrentResult().data, true);

  const verification = Promise.withResolvers<{ amount: number }>();
  const checking = client.fetchQuery(reportQueryOptions(client, 1, 'metrics', 'second', () => verification.promise));
  const failed = assert.rejects(checking);
  assert.equal(observer.getCurrentResult().data, true);
  verification.reject(new ApiError(503));
  await failed;
  assert.equal(observer.getCurrentResult().data, true);

  const restored = await client.fetchQuery(reportQueryOptions(client, 1, 'revenue', 'third', async () => ({ amount: 300 })));
  assert.deepEqual(restored, { amount: 300 });
  assert.equal(observer.getCurrentResult().data, false);
});

test('an ordinary refresh error preserves cached data when access has not been denied', async context => {
  const client = createClient(context);
  const options = reportQueryOptions<{ amount: number }>(client, 1, 'revenue', 'first', async () => { throw new ApiError(503); });
  client.setQueryData(options.queryKey, { amount: 100 });
  await assert.rejects(client.fetchQuery(options));
  assert.deepEqual(client.getQueryData(options.queryKey), { amount: 100 });
  assert.notEqual(client.getQueryData(reportAccessOptions(1).queryKey), true);
});
