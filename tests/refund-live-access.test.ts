import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canReadLiveRefunds, getPortalSection } from '../src/features/portal/portal-navigation.ts';
import { refundPreparationVerified } from '../src/features/refunds/refund-cancellation-evidence.ts';

test('the live refund exception only matches the exact refund route', () => {
  assert.equal(getPortalSection('/portal/sales/refunds', true)?.slug, 'sales/refunds');
  for (const path of ['/portal/sales', '/portal/sales/refunds/other', '/portal/sales/payment']) {
    assert.equal(getPortalSection(path, true)?.slug, 'sales');
  }
  assert.equal(getPortalSection('/portal/sales/refunds', false)?.slug, 'sales');
  assert.equal(canReadLiveRefunds(['refunds.request'], true), true);
  assert.equal(canReadLiveRefunds(['refunds.approve'], true), true);
  assert.equal(canReadLiveRefunds(['sales.manage'], true), false);
  assert.equal(canReadLiveRefunds(['refunds.request'], false), false);
});

test('returned items require linked evidence of removed preparation work', () => {
  const refund = { id: 12, allocationId: 3, targetSource: { kind: 'ORDER_ITEMS', orderId: 2 },
    returnedItems: [{ orderItemId: 4, quantity: 1 }] };
  const evidence = { cancellation: { id: 7, orderId: 2, orderItemId: 4, quantity: 1 },
    item: { id: 4, orderId: 2, cancelledQuantity: 1 }, refundRequests: [{ id: 12, allocationId: 3 }] };
  assert.equal(refundPreparationVerified(refund), false);
  assert.equal(refundPreparationVerified(refund, evidence), true);
  assert.equal(refundPreparationVerified({ ...refund, id: 13 }, evidence), false);
  assert.equal(refundPreparationVerified(refund, { ...evidence, item: { ...evidence.item, cancelledQuantity: 0 } }), false);
});
