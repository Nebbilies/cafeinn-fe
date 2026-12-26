import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runScopedRefundWrite } from '../src/features/refunds/refund-write-session.ts';

test('a confirmed refund write finishes while the related refresh is still pending', async () => {
  const pending = Promise.withResolvers<void>();
  let refreshed = false;
  try {
    const write = runScopedRefundWrite(() => true, async () => 'saved', () => {
      refreshed = true;
      return pending.promise;
    });
    assert.equal(await write, 'saved');
    assert.equal(refreshed, true);
  } finally {
    pending.resolve();
  }
});

test('a response from an expired login is not returned and does not refresh its cache', async () => {
  const pending = Promise.withResolvers<string>();
  let current = true;
  let refreshCount = 0;
  const write = runScopedRefundWrite(() => current, () => pending.promise, async () => { refreshCount++; });
  current = false;
  pending.resolve('saved');
  assert.equal(await write, undefined);
  assert.equal(refreshCount, 0);
});
