import assert from 'node:assert/strict';
import test from 'node:test';
import { tableBoardFilters, tableBoardPath, tableOrderPath, usesPosWorkspace } from '../src/features/orders/table-sales-navigation.ts';
import { parsePaymentEntry, paymentPath, returnPath } from '../src/features/payments/payment-view.ts';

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
