import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelLiveItem, cancelLiveOrder } from '../src/features/refunds/api/refunds-live.api.ts';

test('live cancellation keeps the original key on recovery and verifies the returned target', async (t) => {
  const instant = '2026-12-25T00:00:00.000Z';
  const result = {
    cancellation: { id: 9, orderId: 2, orderItemId: 3, quantity: 1, reason: 'Incorrect item', employeeId: 4, createdAt: instant },
    item: { id: 3, orderId: 2, menuItemId: 4, quantity: 2, preparedQuantity: 0, cancelledQuantity: 1,
      remainingQuantity: 1, unitPrice: 100, lineTotal: 100 },
    order: { orderId: 2, status: 'OPEN', itemsAmount: 100, surchargeAmount: 0, roomCharge: 0,
      totalAmount: 100, paidAmount: 0, refundedAmount: 0, dueAmount: 100 },
    refundRequests: [], replayed: true,
  };
  const calls: { path: string; method: string | undefined; input: unknown }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit | undefined) => {
    calls.push({ path: new URL(url).pathname, method: init?.method, input: JSON.parse(String(init?.body)) });
    if (calls.length === 1) throw new Error('Lost cancellation response');
    if (calls.length === 3) return Response.json({ ...result, order: { ...result.order, orderId: 22 } });
    if (calls.length === 4) return Response.json({ orderId: 2, status: 'CANCELLED', reason: 'Cancelled', cancelledAt: instant });
    return Response.json(result);
  });
  const cancel = () => cancelLiveItem(2, 3, 1, 'Incorrect item', 'same-key');
  await assert.rejects(cancel);
  assert.equal((await cancel()).cancellation.id, 9);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[1], { path: '/api/v1/orders/2/items/3/cancellations', method: 'POST',
    input: { quantity: 1, reason: 'Incorrect item', requestKey: 'same-key' } });
  await assert.rejects(cancel, /target mismatch/);
  assert.equal((await cancelLiveOrder(2, 'Cancelled')).status, 'CANCELLED');
  assert.deepEqual(calls[3], { path: '/api/v1/orders/2/cancel', method: 'POST', input: { reason: 'Cancelled' } });
});
