import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { setupPayments, dump, rejects, rentalSeed, at } = await import('./support/payment-fixture.ts');
const { orderSchema } = await import('../src/features/orders/schemas/order.schema.ts');
const { roomRentalSchema } = await import('../src/features/room-bookings/schemas/room-rental.schema.ts');

const roomCharge = { actualMinutes: 60, billableMinutes: 60, amount: 80_000 };

/** A checked-out rental whose order carries the room charge and one pending item. */
function checkedOutRental() {
  return setupPayments('10:00', {
    seed: {
      rentals: [rentalSeed({ id: 1, checkedOutAt: at('09:00'), endReason: 'CHECKED_OUT', orderId: 1, billing: roomCharge })],
      orders: [{ id: 1, rentalIds: [1], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0, serviceType: 'STUDY_ROOM', serviceRentalId: 1 }],
    },
  });
}

test('P14 paying a checked-out rental clears ORDER_UNPAID only; readiness still waits for pending items and staff', () => {
  const env = checkedOutRental();
  env.pos.addLine(env.pos.findOrder(1)!, { menuItemId: env.itemId('Cà phê sữa'), quantity: 1, notes: null }, at('08:30'));
  env.pos.syncOrderSummary(env.pos.findOrder(1)!);
  assert.deepEqual(env.rentals.getRental(1).allowedActions, ['CHECK_OUT', 'PAY']);
  env.payments.payCash(1, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  const rental = roomRentalSchema.parse(env.rentals.getRental(1));
  assert.deepEqual([rental.status, rental.readyBlockers, rental.allowedActions, rental.order?.paymentState], ['CHECKED_OUT', ['ITEMS_PENDING'], ['CHECK_OUT'], 'PAID']);
  // A paid order with pending lines stays in the preparation queue, and preparing never changes payment.
  const queue = env.preparation.getPreparationQueue({ tab: 'pending', search: '', serviceType: null });
  assert.ok(queue.items.some((item) => item.orderId === 1 && item.status === 'PAID'));
  env.preparation.prepareItems(1, { operationId: env.id(), all: true, throughOrderItemId: env.preparation.getPreparationOrder(1).items.at(-1)!.id });
  assert.deepEqual([env.pos.findOrder(1)!.status, env.pos.findOrder(1)!.paidAmount], ['PAID', 115_000]);
  assert.deepEqual(env.rentals.getRental(1).allowedActions, ['CHECK_OUT', 'CONFIRM_READY']);
  assert.equal(env.rentals.getRental(1).status, 'CHECKED_OUT');
});

test('P16 after payment an add-on for the table creates a new order', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  const next = env.orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [env.line('Bạc xỉu')], requestId: env.id() });
  assert.deepEqual([next.created, next.order.id === order.id], [true, false]);
});

test('P17 while a QR is pending or money is in reconciliation, line writes are refused and nothing changes', () => {
  for (const lock of ['PAYMENT_PENDING', 'PAYMENT_NEEDS_RECONCILIATION'] as const) {
    const env = setupPayments('10:00', { failFlag: lock === 'PAYMENT_NEEDS_RECONCILIATION' });
    const order = env.tableOrder();
    if (lock === 'PAYMENT_PENDING') env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
    else env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
    const locked = orderSchema.parse(env.orders.getOrder(order.id));
    assert.deepEqual([locked.paymentState, locked.allowedActions], [lock === 'PAYMENT_PENDING' ? 'AWAITING_BANK' : 'NEEDS_RECONCILIATION', ['PAY']]);
    const before = dump(env);
    rejects(() => env.orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [env.line('Bạc xỉu')], requestId: env.id() }), lock);
    rejects(() => env.orders.addOrderItems(order.id, { lines: [env.line('Bạc xỉu')], requestId: env.id() }), lock);
    rejects(() => env.orders.cancelOrderItem(order.id, order.items[0].id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }), lock);
    rejects(() => env.orders.cancelOrder(order.id, { reason: 'Nhập nhầm', requestId: env.id() }), lock);
    assert.equal(dump(env), before);
  }
});

test('order DTO: payment state per state, and PAY only for an open order with something due', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  assert.deepEqual([order.paymentState, order.allowedActions], ['UNPAID', ['ADD_ITEMS', 'CANCEL_ITEMS', 'CANCEL_ORDER', 'PAY']]);
  const qr = env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
  assert.equal(env.orders.getOrder(order.id).paymentState, 'AWAITING_BANK');
  env.payments.cancelPayment(qr.payment.id, { requestId: env.id() });
  assert.equal(env.orders.getOrder(order.id).paymentState, 'UNPAID');
  env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  assert.deepEqual([env.orders.getOrder(order.id).paymentState, env.orders.getOrder(order.id).allowedActions], ['PAID', []]);
  const cancelled = env.tableOrder(2);
  env.pos.findOrder(cancelled.id)!.status = 'CANCELLED';
  assert.deepEqual([env.orders.getOrder(cancelled.id).paymentState, env.orders.getOrder(cancelled.id).allowedActions], ['CANCELLED', []]);
});

test('rental DTO: PAY only for a checked-out unpaid rental ended by checkout, never for an in-use or moved-from rental', () => {
  const env = setupPayments('10:00', {
    seed: {
      rentals: [
        rentalSeed({ id: 1, roomId: 1, checkedOutAt: at('09:00'), endReason: 'MOVED', movedToRentalId: 2, orderId: 1, billing: roomCharge }),
        rentalSeed({ id: 2, roomId: 2, checkedInAt: at('09:00'), movedFromRentalId: 1, orderId: 1 }),
      ],
      orders: [{ id: 1, rentalIds: [1, 2], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0 }],
    },
  });
  assert.ok(!env.rentals.getRental(1).allowedActions.includes('PAY'));
  assert.ok(!env.rentals.getRental(2).allowedActions.includes('PAY'));
  env.rentals.checkOut(2);
  assert.ok(env.rentals.getRental(2).allowedActions.includes('PAY'));
  assert.ok(!env.rentals.getRental(1).allowedActions.includes('PAY'));
});

test('checkout while the order is locked puts the room charge on a new open order and leaves the locked amount unchanged', () => {
  const env = setupPayments('10:00', {
    seed: {
      rentals: [rentalSeed({ id: 1 })],
      orders: [],
    },
  });
  const placed = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Cà phê sữa')], requestId: env.id() });
  const qr = env.payments.requestQr(placed.order.id, { expectedAmount: 35_000, requestId: env.id() });
  assert.equal(env.rentals.checkoutPreview(1).itemsAmount, 0); // the locked order is not part of this checkout
  const rental = env.rentals.checkOut(1);
  assert.notEqual(rental.order?.id, placed.order.id);
  assert.deepEqual([rental.order?.status, rental.order?.paymentState, rental.order?.roomCharge], ['OPEN', 'UNPAID', rental.billing?.amount]);
  assert.deepEqual([env.orders.getOrder(placed.order.id).amounts.due, env.payments.getPayment(qr.payment.id).payment.amount], [35_000, 35_000]);
});

test('checkout after a room move keeps the pending QR amount and assigns the new room charge once', () => {
  const env = setupPayments('10:00', { seed: { rentals: [rentalSeed()] } });
  const { to } = env.rentals.moveRental(1, { roomId: 2 });
  const { order } = env.orders.placeOrder({
    context: { serviceType: 'STUDY_ROOM', rentalId: to.id }, lines: [env.line('Trà đào')], requestId: env.id(),
  });
  const oldCharge = env.orders.getOrder(order.id).amounts.roomCharge;
  const { payment, qr } = env.payments.requestQr(order.id, { expectedAmount: env.due(order.id), requestId: env.id() });

  env.set('10:30');
  const checkout = env.rentals.checkOut(to.id);
  const newOrder = checkout.order!;
  assert.notEqual(newOrder.id, order.id);
  assert.equal(newOrder.roomCharge, checkout.billing?.amount);
  assert.ok(newOrder.roomCharge > 0);
  const oldOrder = env.orders.getOrder(order.id);
  assert.equal(oldOrder.rental?.id, to.id);
  assert.deepEqual([oldOrder.amounts.roomCharge, oldOrder.amounts.due], [oldCharge, qr.amount]);
  assert.equal(env.bank.simulateBankEvent(order.id, 'EXACT')?.outcome, 'CONFIRMED');
  assert.equal(env.due(newOrder.id), newOrder.roomCharge);
  assert.deepEqual(
    env.state.allocations.filter((entry) => entry.source === 'ROOM_CHARGE').map((entry) => entry.sourceId),
    [1],
  );
  const { receipt } = env.receipts.issueReceipt(payment.id, { channel: 'VIEW', requestId: env.id() });
  assert.deepEqual([receipt.amounts.total, receipt.amountReceived], [qr.amount, qr.amount]);
});
