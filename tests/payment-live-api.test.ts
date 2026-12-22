import assert from 'node:assert/strict';
import test from 'node:test';
import { readLivePaymentSources } from '../src/features/payments/api/payments-live.api.ts';
import { readLiveCurrentShift } from '../src/features/shifts/api/current-shift-live.api.ts';

test('targeted payment snapshot uses staff transport and rejects incomplete DTOs', async (context) => {
  const signal = new AbortController().signal;
  const fetch = context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.match(url, /\/orders\/12\/payment-sources\?transactionId=23$/);
    assert.equal(init.credentials, 'include');
    assert.equal(init.signal, signal);
    return Response.json({ orderId: 12 });
  });
  await assert.rejects(readLivePaymentSources(12, 23, signal), { name: 'ZodError' });
  assert.equal(fetch.mock.callCount(), 1);
});

test('current shift read treats only SHIFT_NOT_OPEN as a closed shift', async (context) => {
  const fetch = context.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'SHIFT_NOT_OPEN' } }, { status: 409 }));
  assert.equal(await readLiveCurrentShift(), null);
  fetch.mock.mockImplementation(async () => Response.json({ error: { code: 'FORBIDDEN' } }, { status: 403 }));
  await assert.rejects(readLiveCurrentShift(), { code: 'FORBIDDEN' });
});
