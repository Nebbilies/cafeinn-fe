import assert from 'node:assert/strict';
import test from 'node:test';
import { MutationObserver, QueryClient, onlineManager } from '@tanstack/react-query';
import { sessionQuery } from '../src/features/auth/api/auth.api.ts';
import { recordDrawerMovement } from '../src/features/shifts/api/drawer-live.api.ts';
import { closeLiveShift, openLiveShift } from '../src/features/shifts/api/shifts-live.api.ts';
import { ShiftDispatchBlocked, shiftWriteOptions } from '../src/features/shifts/shift-write.ts';

const actor = { id: 11, sessionGeneration: 'A' };
const staff = (scope: typeof actor, permissions: string[] = ['sales.manage']) => ({
  ...scope, permissions, fullName: 'Cashier', roles: ['CASHIER'],
});
const revision = 'a'.repeat(64);
const drawer = {
  shiftId: 7, requestId: '9dcd6fa3-b5ad-4313-aa7f-53ec53953f38',
  kind: 'CASH_IN' as const, amount: 5000, reason: 'Float',
};
type Input = { operation: 'open' | 'close' | 'drawer' };
const commands: Input[] = [{ operation: 'open' }, { operation: 'close' }, { operation: 'drawer' }];
const dispatch = async ({ operation }: Input): Promise<unknown> => {
  switch (operation) {
    case 'open': return openLiveShift({ revision, openingCashAdjustment: 5000 });
    case 'close': return closeLiveShift(7, { revision, countedCash: 5000 });
    case 'drawer': return recordDrawerMovement(drawer);
  }
};
const isBlocked = (reason: ShiftDispatchBlocked['reason']) =>
  (error: unknown) => error instanceof ShiftDispatchBlocked && error.reason === reason;

test('offline shift writes do not pause or POST after reconnect, including a fresh login for the same cashier', async t => {
  const post = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected HTTP request'); });

  for (const replacement of [{ id: 22, sessionGeneration: 'B' }, { id: 11, sessionGeneration: 'A2' }]) {
    const client = new QueryClient();
    client.mount();
    try {
      client.setQueryData(sessionQuery.queryKey, staff(actor));
      onlineManager.setOnline(false);
      const observers = commands.map(command => {
        const observer = new MutationObserver(client, shiftWriteOptions(client, actor, dispatch));
        return { observer, task: observer.mutate(command) };
      });
      await Promise.all(observers.map(({ task }) => assert.rejects(task, isBlocked('offline'))));
      assert.ok(observers.every(({ observer }) => !observer.getCurrentResult().isPaused));
      client.setQueryData(sessionQuery.queryKey, null);
      client.setQueryData(sessionQuery.queryKey, staff(replacement));
      onlineManager.setOnline(true);
      await client.resumePausedMutations();

      for (const command of commands) {
        const stale = new MutationObserver(client, shiftWriteOptions(client, actor, dispatch));
        await assert.rejects(stale.mutate(command), isBlocked('session'));
      }
      assert.equal(post.mock.callCount(), 0);
    } finally {
      onlineManager.setOnline(true);
      client.unmount();
    }
  }
});

test('drawer replay needs current sales permission and deliberately dispatches the original request after reauthentication', async t => {
  const client = new QueryClient();
  const fresh = { ...actor, sessionGeneration: 'A2' };
  const post = t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, options?: RequestInit) => {
    assert.equal(options?.method, 'POST');
    assert.deepEqual(JSON.parse(String(options?.body)), drawer);
    return Response.json({ ...drawer, id: 8, employeeId: actor.id, createdAt: '2026-12-24T03:00:00Z' });
  });
  const replay = new MutationObserver(client, shiftWriteOptions(client, fresh, recordDrawerMovement));
  client.setQueryData(sessionQuery.queryKey, staff(fresh, []));
  await assert.rejects(replay.mutate(drawer), isBlocked('session'));
  assert.equal(post.mock.callCount(), 0);
  client.setQueryData(sessionQuery.queryKey, staff(fresh));
  await client.resumePausedMutations();
  assert.equal(post.mock.callCount(), 0);
  assert.equal((await replay.mutate(drawer)).shiftId, drawer.shiftId);
  assert.equal(post.mock.callCount(), 1);
});
