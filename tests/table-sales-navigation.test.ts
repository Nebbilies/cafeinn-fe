import assert from 'node:assert/strict';
import test from 'node:test';
import { tableBoardFilters, tableBoardPath, tableOrderPath, usesPosWorkspace } from '../src/features/orders/table-sales-navigation.ts';
import { parsePaymentEntry, paymentPath, returnPath } from '../src/features/payments/payment-view.ts';
import type { PaymentSummary } from '../src/features/payments/schemas/payment.schema.ts';

test('the sales board is the default and existing POS contexts keep their route', () => {
  for (const search of ['table=4', 'rental=7', 'order=23', 'new=takeaway', 'choose=1']) {
    assert.equal(usesPosWorkspace(new URLSearchParams(search)), true, search);
  }
  assert.equal(usesPosWorkspace(new URLSearchParams('area=3&q=B05&page=2')), false);
});

test('an order link identifies the order and restores only supported board filters', () => {
  const filters = tableBoardFilters(new URLSearchParams('area=3&state=OCCUPIED&q=B&page=2&pageSize=25&redirect=bad'));
  assert.equal(tableBoardPath(filters), '/portal/sales?area=3&state=OCCUPIED&q=B&page=2&pageSize=25');
  const href = tableOrderPath(5, 23, filters);
  assert.equal(href, '/portal/sales/tables/5/orders?order=23&area=3&state=OCCUPIED&q=B&page=2&pageSize=25');
  const payment = paymentPath(23, 'table-orders', false, filters);
  const entry = parsePaymentEntry(new URL(payment, 'https://example.test').searchParams)!;
  const summary = { order: { id: 23, serviceType: 'DINE_IN', table: { id: 5 } } };
  assert.equal(returnPath(entry, summary as Parameters<typeof returnPath>[1]), href);
});

test('payment preserves board filters when returning to takeaway or room POS', () => {
  const filters = tableBoardFilters(new URLSearchParams('area=3&page=2&pageSize=25'));
  const entry = { from: 'pos', boardFilters: filters } as const;
  const takeaway: Pick<PaymentSummary, 'order' | 'roomCharges'> = {
    order: { id: 23, code: 'DH023', serviceType: 'TAKEAWAY', status: 'PAID', table: null, rental: null },
    roomCharges: [],
  };
  const room: typeof takeaway = {
    order: {
      id: 24, code: 'DH024', serviceType: 'STUDY_ROOM', status: 'PAID', table: null,
      rental: { id: 7, room: { code: 'P02', name: 'Phòng Lá' }, booking: null },
    },
    roomCharges: [],
  };

  assert.equal(returnPath(entry, takeaway), '/portal/sales?order=23&area=3&page=2&pageSize=25');
  assert.equal(returnPath(entry, room), '/portal/sales?rental=7&area=3&page=2&pageSize=25');
  assert.equal(returnPath(entry, undefined), '/portal/sales?area=3&page=2&pageSize=25');
});
