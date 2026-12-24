import assert from 'node:assert/strict';
import test from 'node:test';
import { readDrawerAttempt } from '../src/features/shifts/drawer-recovery.ts';
import { recordDrawerMovement } from '../src/features/shifts/api/drawer-live.api.ts';
import { ApiError } from '../src/shared/api/api-error.ts';

const input = { shiftId: 4, requestId: '9dcd6fa3-b5ad-4313-aa7f-53ec53953f38', kind: 'CASH_OUT', amount: 2000, reason: 'Change float' } as const;

test('stored drawer recovery retains the original shift and is available only to the original employee', () => {
  const raw = JSON.stringify({ employeeId: 8, input });
  assert.deepEqual(readDrawerAttempt(raw, 8), input);
  assert.equal(readDrawerAttempt(raw, 9), null);
});

test('drawer replay after shift change sends the exact request and preserves BE refusal', async t => {
  const body = readDrawerAttempt(JSON.stringify({ employeeId: 8, input }), 8)!;
  let response: Response;
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, options?: RequestInit) => {
    assert.match(String(url), /\/shifts\/current\/cash-movements$/);
    assert.equal(options?.method, 'POST');
    assert.deepEqual(JSON.parse(String(options?.body)), input);
    return response;
  });
  response = Response.json({ id: 20, employeeId: 8, createdAt: '2026-12-24T01:00:00Z', ...input });
  assert.equal((await recordDrawerMovement(body)).shiftId, 4);
  for (const code of ['SHIFT_NOT_OPEN', 'SHIFT_TARGET_CHANGED', 'SHIFT_REQUEST_CONFLICT']) {
    response = Response.json({ error: { code } }, { status: 409 });
    await assert.rejects(recordDrawerMovement(body), (error: unknown) => error instanceof ApiError && error.code === code);
  }
});
