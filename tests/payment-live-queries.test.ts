import assert from 'node:assert/strict';
import test from 'node:test';
import { livePaymentKeys } from '../src/features/payments/api/payments-live.queries.ts';

test('live source queries are scoped by session, order and watched transaction', () => {
  assert.deepEqual(livePaymentKeys.sources('staff', 1, null), ['private', 'payments', 'live', 'staff', 'sources', 1, null]);
  assert.notDeepEqual(livePaymentKeys.sources('staff', 1, 2), livePaymentKeys.sources('staff', 1, null));
  assert.notDeepEqual(livePaymentKeys.sources('staff', 1, 2), livePaymentKeys.sources('other', 1, 2));
  assert.notDeepEqual(livePaymentKeys.sources('staff', 1, 2, true), livePaymentKeys.sources('staff', 1, 2));
});
