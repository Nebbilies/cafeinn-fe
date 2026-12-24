import assert from 'node:assert/strict';
import test from 'node:test';
import { readCloseTarget, rememberCloseTarget } from '../src/features/shifts/close-recovery.ts';

test('reload reads only the close target for the same authenticated account and server session', () => {
  const actor = { id: 11, sessionId: 'server-session', sessionGeneration: 'first' };
  const cache = new Map<string, string>();
  const storage = {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => { cache.set(key, value); },
    removeItem: (key: string) => { cache.delete(key); },
  };
  rememberCloseTarget(actor, 5, storage);
  assert.equal(readCloseTarget({ ...actor, sessionGeneration: 'after-reload' }, storage), 5);
  assert.equal(readCloseTarget({ ...actor, id: 12 }, storage), null);
  assert.equal(readCloseTarget({ ...actor, sessionId: 'different-login' }, storage), null);
  assert.ok([...cache.values()].every(value => !value.includes('countedCash')));
  rememberCloseTarget(actor, null, storage);
  assert.equal(readCloseTarget(actor, storage), null);
});
