import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { ApiError } from '../src/shared/api/api-error.ts';
import { auditAccessOptions, auditQueryOptions } from '../src/features/audit-log/api/audit-log.queries.ts';

function createClient(context: TestContext) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  context.after(() => client.clear());
  return client;
}

for (const status of [401, 403]) {
  test(`audit ${status} evicts every cached filter and page for only the denied account`, async context => {
    const client = createClient(context);
    for (const params of ['page=1', 'page=2', 'action=REPORT_EXPORTED']) {
      client.setQueryData(['private', 'audit-log', 1, params], { items: ['sensitive entry'] });
    }
    const otherAccount = ['private', 'audit-log', 2, 'page=1'];
    const report = ['private', 'reports', 1, 'revenue', 'first'];
    client.setQueryData(otherAccount, { items: ['other account'] });
    client.setQueryData(report, { amount: 100 });

    await assert.rejects(client.fetchQuery(auditQueryOptions(client, 1, 'page=1', async () => { throw new ApiError(status); })));

    assert.equal(client.getQueryData(auditAccessOptions(1).queryKey), true);
    assert.equal(client.getQueryCache().findAll({ queryKey: ['private', 'audit-log', 1] }).length, 0);
    assert.deepEqual(client.getQueryData(otherAccount), { items: ['other account'] });
    assert.deepEqual(client.getQueryData(report), { amount: 100 });
    assert.equal(client.getQueryData(auditAccessOptions(2).queryKey), undefined);
  });

  test(`audit ${status} repeated retry returns to idle and a successful retry restores access`, async context => {
    const client = createClient(context);
    const accessKey = auditAccessOptions(1).queryKey;
    let denied = true;
    let attempts = 0;
    const observer = new QueryObserver(client, {
      ...auditQueryOptions(client, 1, 'first', async () => {
        attempts++;
        if (denied) throw new ApiError(status);
        return { items: ['fresh entry'] };
      }),
      enabled: false,
      retry: 3,
    });
    context.after(observer.subscribe(() => {}));
    for (let attempt = 1; attempt <= 3; attempt++) {
      await observer.refetch();
      assert.equal(observer.getCurrentResult().isFetching, false);
      assert.equal(client.getQueryData(accessKey), true);
      assert.equal(attempts, attempt);
    }

    denied = false;
    assert.deepEqual((await observer.refetch()).data, { items: ['fresh entry'] });
    assert.equal(client.getQueryData(accessKey), false);
    assert.equal(attempts, 4);
  });
}

test('audit denial cancels in-flight pages and retries; a late success cannot unlock access', async context => {
  const client = createClient(context);
  const pending = Promise.withResolvers<{ items: string[] }>();
  let oldSignal: AbortSignal | undefined;
  const oldRequest = client.fetchQuery(auditQueryOptions(client, 1, 'page=2', signal => {
    oldSignal = signal;
    return pending.promise;
  }));
  const cancelled = assert.rejects(oldRequest);
  let attempts = 0;
  const retrying = client.fetchQuery({
    ...auditQueryOptions(client, 1, 'action=REPORT_EXPORTED', async () => {
      attempts++;
      throw new ApiError(503);
    }),
    retry: 3,
    retryDelay: 60_000,
  });
  const retryCancelled = assert.rejects(retrying);
  await Promise.resolve();
  await assert.rejects(client.fetchQuery(auditQueryOptions(client, 1, 'page=1', async () => { throw new ApiError(403); })));
  await Promise.all([cancelled, retryCancelled]);
  assert.equal(oldSignal?.aborted, true);
  pending.resolve({ items: ['old sensitive entry'] });
  await pending.promise;
  assert.equal(attempts, 1);
  assert.equal(client.getQueryData(auditAccessOptions(1).queryKey), true);
  assert.equal(client.getQueryCache().findAll({ queryKey: ['private', 'audit-log', 1] }).length, 0);
});

test('audit denial survives remounts and failed verification until fresh data succeeds', async context => {
  const client = createClient(context);
  const access = auditAccessOptions(1);
  await assert.rejects(client.fetchQuery(auditQueryOptions(client, 1, 'page=1', async () => { throw new ApiError(403); })));
  const observer = new QueryObserver(client, access);
  context.after(observer.subscribe(() => {}));
  assert.equal(observer.getCurrentResult().data, true);

  const pending = Promise.withResolvers<{ items: string[] }>();
  const checking = client.fetchQuery(auditQueryOptions(client, 1, 'action=REPORT_EXPORTED', () => pending.promise));
  const failed = assert.rejects(checking);
  assert.equal(observer.getCurrentResult().data, true);
  pending.reject(new ApiError(503));
  await failed;
  assert.equal(observer.getCurrentResult().data, true);

  await client.fetchQuery(auditQueryOptions(client, 1, 'page=2', async () => ({ items: ['fresh entry'] })));
  assert.equal(observer.getCurrentResult().data, false);
});

test('an ordinary audit refresh error does not revoke access or evict cached pages', async context => {
  const client = createClient(context);
  const options = auditQueryOptions<{ items: string[] }>(client, 1, 'page=1', async () => { throw new ApiError(503); });
  client.setQueryData(options.queryKey, { items: ['cached entry'] });
  await assert.rejects(client.fetchQuery(options));
  assert.deepEqual(client.getQueryData(options.queryKey), { items: ['cached entry'] });
  assert.notEqual(client.getQueryData(auditAccessOptions(1).queryKey), true);
});
