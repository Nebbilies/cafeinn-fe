import assert from 'node:assert/strict';
import test from 'node:test';
import { getOrder, getPosMenu, getServiceContexts, getTableOrders, placeOrder, releaseTable } from '../src/features/orders/api/orders.api.ts';
import { prepareItems } from '../src/features/orders/api/preparation.api.ts';
import { getPaymentSummary, payCash } from '../src/features/payments/api/payments.api.ts';
import { resetFixtureBackend } from '../src/features/room-bookings/api/fixture-backend.ts';

test('every occupied demo table has a visit and the reconciliation order blocks release', async () => {
  resetFixtureBackend();
  const { tables } = await getServiceContexts();
  for (const table of tables.filter((table) => table.occupancy === 'OCCUPIED')) {
    assert.ok(table.visitId, `${table.code} should have an active visit`);
  }
  const table = tables.find((table) => table.code === 'B08')!;
  const order = await getOrder(table.openOrder!.id);
  assert.equal(order.paymentState, 'NEEDS_RECONCILIATION');
  assert.deepEqual(await releaseTable(table.id, table.visitId!), {
    status: 'BLOCKED', blockers: [{ id: order.id, code: order.code, unpaid: true, pendingUnits: 0 }],
  });
});

test('table release identifies the exact unpaid order and waits for preparation after collection', async () => {
  resetFixtureBackend();
  const occupied = await getTableOrders(1);
  const visit = occupied.table.visitId!;
  const order = await getOrder(occupied.table.openOrder!.id);
  const blocked = [{ id: order.id, code: order.code, unpaid: true, pendingUnits: order.preparation.pendingUnits }];
  assert.deepEqual(occupied.blockers, blocked);
  assert.deepEqual(await releaseTable(1, visit), { status: 'BLOCKED', blockers: blocked });

  const { amounts: { due: amountDue } } = await getPaymentSummary(order.id);
  await payCash(order.id, { expectedAmount: amountDue, cashReceived: amountDue, requestId: 'release-pay' });
  assert.equal((await getTableOrders(1)).table.occupancy, 'OCCUPIED');
  assert.deepEqual(await releaseTable(1, visit), {
    status: 'BLOCKED', blockers: [{ ...blocked[0], unpaid: false }],
  });

  await prepareItems(order.id, { operationId: 'release-prepare', all: true, throughOrderItemId: order.items.at(-1)!.id });
  const attempts = await Promise.all([releaseTable(1, visit), releaseTable(1, visit)]);
  assert.deepEqual(attempts.map((result) => result.status), ['RELEASED', 'STALE_VISIT']);
  const released = await getTableOrders(1);
  assert.equal(released.table.occupancy, 'VACANT');
  assert.deepEqual(released.orders.map(({ id, visitId }) => [id, visitId]), [[order.id, visit]]);
});

test('orders placed after payment share the visit and an old receipt cannot release a new visit', async () => {
  resetFixtureBackend();
  const tableId = 3;
  const context = { serviceType: 'DINE_IN', tableId } as const;
  const lines = [{ menuItemId: (await getPosMenu()).items[0].id, quantity: 1, notes: null }];
  const first = (await placeOrder({ context, lines, requestId: 'visit-first' })).order;
  const { amounts: { due: amountDue } } = await getPaymentSummary(first.id);
  await payCash(first.id, { expectedAmount: amountDue, cashReceived: amountDue, requestId: 'visit-pay-first' });
  await prepareItems(first.id, { operationId: 'visit-first-prepared', all: true, throughOrderItemId: first.items.at(-1)!.id });
  const second = (await placeOrder({ context, lines, requestId: 'visit-second' })).order;
  const active = await getTableOrders(tableId);
  assert.equal(active.table.visitId, first.id);
  assert.deepEqual(active.orders.map(({ id, visitId }) => [id, visitId]), [[second.id, first.id], [first.id, first.id]]);

  const secondPayment = await getPaymentSummary(second.id);
  await payCash(second.id, { expectedAmount: secondPayment.amounts.due, cashReceived: secondPayment.amounts.due, requestId: 'visit-pay-second' });
  await prepareItems(second.id, { operationId: 'visit-second-prepared', all: true, throughOrderItemId: second.items.at(-1)!.id });
  assert.deepEqual(await releaseTable(tableId, first.id), { status: 'RELEASED' });

  const next = (await placeOrder({ context, lines, requestId: 'next-visit' })).order;
  assert.deepEqual(await releaseTable(tableId, first.id), { status: 'STALE_VISIT' });
  assert.equal((await getTableOrders(tableId)).table.visitId, next.id);
});
