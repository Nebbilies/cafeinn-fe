import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { setupPayments, rentalSeed, at, rejects } = await import('./support/payment-fixture.ts');
const { orderSchema } = await import('../src/features/orders/schemas/order.schema.ts');

// BL-062 cancellation (docs/refunds-and-shifts.md, X1–X9): the order store cancels unprepared units
// and whole unpaid orders with a reason, and never deletes a line.

type Env = ReturnType<typeof setupPayments>;

/** Everything a refused cancellation must leave as it was. */
const dump = (env: Env) => JSON.stringify([
  env.room.orders, env.room.rentals, env.pos.lines, env.pos.tables, env.pos.cancellations, env.state.payments, env.pos.shift.shifts,
]);

const lineOf = (env: Env, orderItemId: number) => env.pos.lines.find((line) => line.id === orderItemId)!;

test('X2 the reason is mandatory, 1–255 characters after trimming; no shift is needed', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const coffee = order.items[0];
  const before = dump(env);
  for (const reason of ['', '   ', 'x'.repeat(256)]) {
    rejects(() => env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 1, reason, requestId: env.id() }), 'VALIDATION_ERROR');
    rejects(() => env.orders.cancelOrder(order.id, { reason, requestId: env.id() }), 'VALIDATION_ERROR');
  }
  assert.equal(dump(env), before);
  env.pos.shift.close({ countedCash: 0, explanation: null });
  const cancelled = env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 1, reason: '  Khách đổi ý  ', requestId: env.id() });
  assert.equal(cancelled.items[0].cancelledQuantity, 1);
  assert.equal(env.pos.cancellations.at(-1)!.reason, 'Khách đổi ý');
  assert.equal(env.orders.cancelOrder(order.id, { reason: 'x'.repeat(255), requestId: env.id() }).status, 'CANCELLED');
});

test('X3 a paid order, a pending QR and a collection in reconciliation refuse every cancellation', () => {
  const env = setupPayments('10:00', { failFlag: true });
  const reconciling = env.tableOrder(1);
  env.payments.payCash(reconciling.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }); // 4a: ORDER_UPDATE_FAILED
  const pending = env.tableOrder(2);
  env.payments.requestQr(pending.id, { expectedAmount: 115_000, requestId: env.id() });
  const paid = env.tableOrder(3);
  env.payments.payCash(paid.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  const before = dump(env);
  for (const [order, code] of [[reconciling, 'PAYMENT_NEEDS_RECONCILIATION'], [pending, 'PAYMENT_PENDING'], [paid, 'ORDER_ALREADY_PAID']] as const) {
    rejects(() => env.orders.cancelOrderItem(order.id, order.items[0].id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }), code);
    rejects(() => env.orders.cancelOrder(order.id, { reason: 'Nhập nhầm', requestId: env.id() }), code);
    const dto = env.orders.getOrder(order.id);
    assert.equal(dto.allowedActions.includes('CANCEL_ITEMS'), false);
    assert.equal(dto.allowedActions.includes('CANCEL_ORDER'), false);
  }
  assert.deepEqual(env.orders.getOrder(pending.id).cancelBlockers, ['PAYMENT_IN_PROGRESS']);
  assert.deepEqual(env.orders.getOrder(paid.id).cancelBlockers, []);
  assert.equal(dump(env), before);
  rejects(() => env.orders.cancelOrder(999, { reason: 'Nhập nhầm', requestId: env.id() }), 'ORDER_NOT_FOUND');
  rejects(() => env.orders.cancelOrderItem(paid.id, 999, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }), 'ORDER_ALREADY_PAID');
  const open = env.tableOrder(4);
  rejects(() => env.orders.cancelOrderItem(open.id, 999, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }), 'ORDER_ITEM_NOT_FOUND');
});

test('X4 the quantity is a whole number up to the unprepared remainder; prepared units cannot be cancelled', () => {
  const env = setupPayments();
  const order = env.tableOrder(); // Cà phê sữa ×2, Trà đào ×1
  const coffee = order.items[0];
  env.preparation.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: coffee.id, quantity: 1 }] });
  const before = dump(env);
  for (const quantity of [0, -1, 1.5, Number.NaN]) {
    rejects(() => env.orders.cancelOrderItem(order.id, coffee.id, { quantity, reason: 'Nhập nhầm', requestId: env.id() }), 'VALIDATION_ERROR');
  }
  rejects(() => env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 2, reason: 'Nhập nhầm', requestId: env.id() }), 'CANCEL_QUANTITY_EXCEEDED', { orderItemId: coffee.id, remainingQuantity: 1 });
  assert.equal(dump(env), before);
  // A partly prepared line cancels only its unprepared part.
  const after = env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }).items[0];
  assert.deepEqual([after.quantity, after.preparedQuantity, after.cancelledQuantity, after.remainingQuantity, after.status], [2, 1, 1, 0, 'PREPARED']);
  // The kitchen prepared the tea meanwhile: the dialog's quantity is now too high.
  const tea = order.items[1];
  env.preparation.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: tea.id, quantity: 1 }] });
  rejects(() => env.orders.cancelOrderItem(order.id, tea.id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }), 'CANCEL_QUANTITY_EXCEEDED', { remainingQuantity: 0 });
});

test('X5 one step updates the counts, amounts, the summary BL-057 reads, the queue and the stored record', () => {
  const env = setupPayments('10:00', { account: () => ({ id: 7, name: 'Lê Thu Hà' }) });
  const order = env.tableOrder(); // 2 × 35 000 + 45 000
  const coffee = order.items[0];
  const stored = env.room.orders.find((item) => item.id === order.id)!;
  assert.deepEqual([stored.itemsAmount, stored.pendingItems], [115_000, 3]);
  env.set('10:05');
  const result = env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 1, reason: 'Khách đổi ý', requestId: env.id() });
  assert.ok(orderSchema.safeParse(result).success);
  const line = result.items[0];
  assert.deepEqual([line.quantity, line.cancelledQuantity, line.remainingQuantity, line.unitPrice, line.amount], [2, 1, 1, 35_000, 35_000]);
  assert.deepEqual([result.amounts.items, result.amounts.total, result.amounts.due, result.preparation.cancelledUnits], [80_000, 80_000, 80_000, 1]);
  assert.deepEqual([stored.itemsAmount, stored.pendingItems], [80_000, 2]);
  const queued = env.preparation.getPreparationOrder(order.id);
  assert.equal(queued.items.find((item) => item.id === coffee.id)!.remainingQuantity, 1);
  assert.deepEqual(env.pos.cancellations, [{
    orderId: order.id, orderItemId: coffee.id, quantity: 1, reason: 'Khách đổi ý', actor: { id: 7, name: 'Lê Thu Hà' }, at: at('10:05'),
  }]);
  assert.equal(env.pos.audit.at(-1)!.action, 'ORDER_ITEMS_CANCELLED');
  assert.equal(lineOf(env, coffee.id).quantity, 2); // the original quantity is never lowered
});

test('X6 cancelling the order cancels every remaining unit with one reason', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  assert.deepEqual(order.cancelBlockers, []);
  assert.ok(order.allowedActions.includes('CANCEL_ORDER'));
  const result = env.orders.cancelOrder(order.id, { reason: 'Nhập nhầm', requestId: env.id() });
  assert.ok(orderSchema.safeParse(result).success);
  assert.deepEqual([result.status, result.paymentState, result.amounts.total, result.amounts.due, result.allowedActions], ['CANCELLED', 'CANCELLED', 0, 0, []]);
  assert.deepEqual(result.items.map((item) => [item.status, item.quantity, item.cancelledQuantity]), [['CANCELLED', 2, 2], ['CANCELLED', 1, 1]]);
  assert.deepEqual(env.pos.cancellations.map((entry) => [entry.orderItemId, entry.quantity, entry.reason]), [[order.items[0].id, 2, 'Nhập nhầm'], [order.items[1].id, 1, 'Nhập nhầm']]);
  assert.equal(env.pos.audit.at(-1)!.action, 'ORDER_CANCELLED');
  // Gone from the queue and from the table's release blockers.
  assert.equal(env.preparation.getPreparationQueue({ tab: 'pending', search: '', serviceType: null }).items.some((item) => item.orderId === order.id), false);
  assert.deepEqual(env.orders.getTableOrders(1).blockers, []);
  rejects(() => env.orders.cancelOrder(order.id, { reason: 'Nhập nhầm', requestId: env.id() }), 'ORDER_CANCELLED');
  rejects(() => env.orders.cancelOrderItem(order.id, order.items[0].id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }), 'ORDER_CANCELLED');
  rejects(() => env.payments.payCash(order.id, { expectedAmount: 0, cashReceived: 0, requestId: env.id() }), 'ORDER_CANCELLED');
});

test('X6 prepared units, a surcharge or a room charge block cancelling the order; single items still can be', () => {
  const env = setupPayments('10:00', { seed: { rentals: [rentalSeed()] } });
  const prepared = env.tableOrder(1);
  env.preparation.prepareItems(prepared.id, { operationId: env.id(), lines: [{ orderItemId: prepared.items[1].id, quantity: 1 }] });
  const surcharged = env.tableOrder(2, true);
  const roomOrder = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Cà phê đen')], requestId: env.id() }).order;
  env.rentals.checkOut(1);
  const before = dump(env);
  for (const [order, blockers] of [[prepared, ['ITEMS_PREPARED']], [surcharged, ['OTHER_CHARGES']], [roomOrder, ['OTHER_CHARGES']]] as const) {
    const dto = env.orders.getOrder(order.id);
    assert.deepEqual([dto.cancelBlockers, dto.allowedActions.includes('CANCEL_ORDER')], [blockers, false]);
    rejects(() => env.orders.cancelOrder(order.id, { reason: 'Nhập nhầm', requestId: env.id() }), 'ORDER_NOT_CANCELLABLE', { cancelBlockers: blockers });
  }
  assert.equal(dump(env), before);
  const items = env.orders.cancelOrderItem(surcharged.id, surcharged.items[0].id, { quantity: 2, reason: 'Nhập nhầm', requestId: env.id() });
  assert.deepEqual([items.status, items.amounts.items, items.amounts.surcharges, items.amounts.due], ['OPEN', 45_000, 60_000, 105_000]);
});

test('X6 an order with nothing left on it can still be cancelled', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  env.orders.cancelOrderItem(order.id, order.items[0].id, { quantity: 2, reason: 'Nhập nhầm', requestId: env.id() });
  const empty = env.orders.cancelOrderItem(order.id, order.items[1].id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() });
  assert.deepEqual([empty.status, empty.amounts.total], ['OPEN', 0]);
  assert.deepEqual(empty.allowedActions.filter((action) => action.startsWith('CANCEL') || action === 'PAY'), ['CANCEL_ORDER']);
  const cancelled = env.orders.cancelOrder(order.id, { reason: 'Khách đổi ý', requestId: env.id() });
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(env.pos.cancellations.length, 2); // no unit was left to record
});

test('X7 a line cancelled to zero stays on the order as CANCELLED', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const tea = order.items[1];
  const result = env.orders.cancelOrderItem(order.id, tea.id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() });
  assert.deepEqual(result.items.map((item) => item.id), order.items.map((item) => item.id));
  const line = result.items[1];
  assert.deepEqual([line.status, line.quantity, line.cancelledQuantity, line.amount], ['CANCELLED', 1, 1, 0]);
  assert.equal(result.status, 'OPEN');
});

test('X8 cancelling keeps the table and the rental in use', () => {
  const env = setupPayments('10:00', { seed: { rentals: [rentalSeed()] } });
  const table = env.tableOrder(1);
  env.orders.cancelOrder(table.id, { reason: 'Nhập nhầm', requestId: env.id() });
  const tables = env.orders.getServiceContexts().tables;
  assert.equal(tables.find((entry) => entry.id === 1)!.occupancy, 'OCCUPIED');
  const roomOrder = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Cà phê đen')], requestId: env.id() }).order;
  env.orders.cancelOrder(roomOrder.id, { reason: 'Nhập nhầm', requestId: env.id() });
  assert.equal(env.rentals.getRental(1).status, 'IN_USE');
  // The next confirmation for the room starts a new order; checkout no longer joins the cancelled one.
  const next = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Trà đào')], requestId: env.id() });
  assert.deepEqual([next.created, next.order.id !== roomOrder.id], [true, true]);
});

test('W1 a repeated requestId returns the stored result; the same id for another target is refused', () => {
  const env = setupPayments();
  const order = env.tableOrder(1);
  const coffee = order.items[0];
  const first = env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 1, reason: 'Nhập nhầm', requestId: 'cancel-a' });
  const again = env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 1, reason: 'Nhập nhầm', requestId: 'cancel-a' });
  assert.deepEqual(again, first);
  assert.equal(lineOf(env, coffee.id).cancelledQuantity, 1);
  assert.equal(env.pos.cancellations.length, 1);
  rejects(() => env.orders.cancelOrderItem(order.id, order.items[1].id, { quantity: 1, reason: 'Nhập nhầm', requestId: 'cancel-a' }), 'VALIDATION_ERROR');
  rejects(() => env.orders.cancelOrderItem(order.id, coffee.id, { quantity: 1, reason: 'Nhập nhầm', requestId: '' }), 'VALIDATION_ERROR');
  const other = env.tableOrder(2);
  const cancelled = env.orders.cancelOrder(other.id, { reason: 'Nhập nhầm', requestId: 'cancel-b' });
  assert.deepEqual(env.orders.cancelOrder(other.id, { reason: 'Nhập nhầm', requestId: 'cancel-b' }), cancelled);
  rejects(() => env.orders.cancelOrder(order.id, { reason: 'Nhập nhầm', requestId: 'cancel-b' }), 'VALIDATION_ERROR');
  assert.equal(env.orders.getOrder(order.id).status, 'OPEN');
});
