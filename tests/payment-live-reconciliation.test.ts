import assert from 'node:assert/strict';
import test from 'node:test';
import { singleOrderAllocation } from '../src/features/payments/payment-live-allocation.ts';

test('allocates the complete receipt across eligible sources of one order', () => {
  const sources = [
    { orderId: 7, amount: 50 },
    { roomRentalId: 9, amount: 60 },
  ];
  assert.deepEqual(singleOrderAllocation(sources, 100), [
    { orderId: 7, amount: 50 }, { roomRentalId: 9, amount: 50 },
  ]);
  assert.equal(singleOrderAllocation(sources, 111), null);
});
