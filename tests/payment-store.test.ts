import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { setupPayments, dump, rejects, rentalSeed, at } = await import('./support/payment-fixture.ts');
const { paymentResultSchema, paymentSummarySchema, qrResultSchema } = await import('../src/features/payments/schemas/payment.schema.ts');

test('P1 no open shift: cash and QR are refused and nothing changes, while the summary still loads', () => {
  const env = setupPayments('10:00', { shiftOpen: false });
  // An order placed before the shift closed.
  env.openShift(1);
  const placed = env.tableOrder();
  env.pos.shift.close({ countedCash: 0, explanation: null });
  const before = dump(env);
  const summary = paymentSummarySchema.parse(env.payments.getPaymentSummary(placed.id));
  assert.deepEqual([summary.shift, summary.allowedActions, summary.blockers], [null, [], ['SHIFT_NOT_OPEN']]);
  rejects(() => env.payments.payCash(placed.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() }), 'SHIFT_NOT_OPEN');
  rejects(() => env.payments.requestQr(placed.id, { expectedAmount: 115_000, requestId: env.id() }), 'SHIFT_NOT_OPEN');
  assert.equal(dump(env), before);
});

test('P1 paid, cancelled, nothing due, pending QR and reconciliation each block collection with their own code', () => {
  const env = setupPayments();
  const paid = env.tableOrder(1);
  env.payments.payCash(paid.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  rejects(() => env.payments.payCash(paid.id, { expectedAmount: 0, cashReceived: 0, requestId: env.id() }), 'ORDER_ALREADY_PAID');

  const cancelled = env.tableOrder(2);
  env.pos.findOrder(cancelled.id)!.status = 'CANCELLED';
  rejects(() => env.payments.requestQr(cancelled.id, { expectedAmount: 115_000, requestId: env.id() }), 'ORDER_CANCELLED');

  const empty = env.tableOrder(3);
  for (const item of env.orders.getOrder(empty.id).items) env.orders.cancelOrderItem(empty.id, item.id, { quantity: item.remainingQuantity, reason: 'Nhập nhầm', requestId: env.id() });
  assert.deepEqual(env.payments.getPaymentSummary(empty.id).blockers, ['NOTHING_TO_COLLECT']);
  rejects(() => env.payments.payCash(empty.id, { expectedAmount: 0, cashReceived: 0, requestId: env.id() }), 'NOTHING_TO_COLLECT');

  const pending = env.tableOrder(4);
  env.payments.requestQr(pending.id, { expectedAmount: 115_000, requestId: env.id() });
  rejects(() => env.payments.payCash(pending.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() }), 'PAYMENT_PENDING');
  rejects(() => env.payments.requestQr(pending.id, { expectedAmount: 115_000, requestId: env.id() }), 'PAYMENT_PENDING');

  const failed = env.tableOrder(5);
  env.flag.value = true;
  env.payments.payCash(failed.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() });
  rejects(() => env.payments.payCash(failed.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() }), 'PAYMENT_NEEDS_RECONCILIATION');
  rejects(() => env.payments.requestQr(failed.id, { expectedAmount: 115_000, requestId: env.id() }), 'PAYMENT_NEEDS_RECONCILIATION');
});

test('P2 the summary lists items, surcharges and the room charges of every rental on the order, each once', () => {
  const env = setupPayments('10:00', {
    seed: {
      rentals: [
        rentalSeed({ id: 1, roomId: 1, checkedInAt: at('08:00'), checkedOutAt: at('09:00'), endReason: 'MOVED', movedToRentalId: 2, orderId: 1, billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 } }),
        rentalSeed({ id: 2, roomId: 2, checkedInAt: at('09:00'), checkedOutAt: at('10:00'), endReason: 'CHECKED_OUT', movedFromRentalId: 1, orderId: 1, billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 } }),
      ],
      orders: [{ id: 1, rentalIds: [1, 2], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0 }],
    },
  });
  env.pos.addLine(env.pos.findOrder(1)!, { menuItemId: env.itemId('Cà phê sữa'), quantity: 3, notes: null }, at('09:30')).cancelledQuantity = 1;
  env.pos.syncOrderSummary(env.pos.findOrder(1)!);
  env.pos.surcharges.push({ id: env.pos.takeSurchargeId(), orderId: 1, label: 'Acoustic', unitPrice: 30_000, quantity: 2 });
  const summary = paymentSummarySchema.parse(env.payments.getPaymentSummary(1));
  assert.deepEqual(summary.items.map((item) => [item.name, item.quantity, item.cancelledQuantity, item.amount]), [['Cà phê sữa', 3, 1, 70_000]]);
  assert.deepEqual(summary.surcharges.map((item) => item.amount), [60_000]);
  assert.deepEqual(summary.roomCharges.map((charge) => [charge.rentalId, charge.room.code, charge.amount]), [[1, 'P01', 80_000], [2, 'P02', 80_000]]);
  assert.deepEqual(summary.amounts, { items: 70_000, surcharges: 60_000, roomCharge: 160_000, total: 290_000, paid: 0, due: 290_000, refunded: 0 });
  assert.equal(summary.order.serviceType, 'STUDY_ROOM');
});

test('P3/P5 cash below the due amount or not a whole amount is refused and nothing is written', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const before = dump(env);
  rejects(() => env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 100_000, requestId: env.id() }), 'CASH_INSUFFICIENT', { due: 115_000 });
  rejects(() => env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 120_000.5, requestId: env.id() }), 'VALIDATION_ERROR');
  rejects(() => env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: -1, requestId: env.id() }), 'VALIDATION_ERROR');
  rejects(() => env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: '' }), 'VALIDATION_ERROR');
  assert.equal(dump(env), before);
  const exact = env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  assert.equal(exact.payment.change, 0);
});

test('P4 an item added after the summary was read changes the amount: the confirmation is refused with the new summary', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  env.orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [env.line('Bạc xỉu')], requestId: env.id() });
  const before = dump(env);
  assert.throws(() => env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() }), (error: unknown) => {
    const summary = (error as { code: string; summary?: { amounts: { due: number } } });
    return summary.code === 'AMOUNT_CHANGED' && summary.summary?.amounts.due === 154_000;
  });
  rejects(() => env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() }), 'AMOUNT_CHANGED');
  assert.equal(dump(env), before);
});

test('P6 cash: one confirmed collection on the current shift, allocated to every source, and the order paid', () => {
  const env = setupPayments();
  const order = env.tableOrder(1, true);
  const requestId = env.id();
  const result = paymentResultSchema.parse(env.payments.payCash(order.id, { expectedAmount: 175_000, cashReceived: 200_000, requestId }));
  assert.deepEqual(
    [result.payment.code, result.payment.method, result.payment.status, result.payment.amount, result.payment.cashReceived, result.payment.change, result.payment.shift],
    ['GD001', 'CASH', 'CONFIRMED', 175_000, 200_000, 25_000, { id: 1, code: 'Ca 01' }],
  );
  assert.deepEqual(env.state.allocations.map((item) => [item.source, item.amount]), [['ITEMS', 115_000], ['SURCHARGE', 60_000]]);
  assert.deepEqual([env.pos.findOrder(order.id)!.status, env.pos.findOrder(order.id)!.paidAmount], ['PAID', 175_000]);
  assert.deepEqual([result.summary.paymentState, result.summary.amounts.due, result.summary.lastPayment?.code], ['PAID', 0, 'GD001']);
  assert.ok(env.state.audit.some((entry) => entry.action === 'PAYMENT_CONFIRMED'));

  // A repeated request id returns the stored result and collects nothing more.
  const before = dump(env);
  assert.deepEqual(env.payments.payCash(order.id, { expectedAmount: 175_000, cashReceived: 200_000, requestId }), result);
  assert.equal(dump(env), before);
  // The same id for another order is rejected instead of replaying this result.
  const other = env.tableOrder(2);
  rejects(() => env.payments.payCash(other.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId }), 'VALIDATION_ERROR');
});

test('P7 4a: the collection is kept with its shift, the order stays open in reconciliation, and the flag is used once', () => {
  const env = setupPayments('10:00', { failFlag: true });
  const order = env.tableOrder();
  const result = env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() });
  assert.deepEqual([result.payment.status, result.payment.reconciliationReason, result.payment.shift.code], ['NEEDS_RECONCILIATION', 'ORDER_UPDATE_FAILED', 'Ca 01']);
  assert.deepEqual(env.state.allocations, []);
  assert.deepEqual([env.pos.findOrder(order.id)!.status, result.summary.paymentState], ['OPEN', 'NEEDS_RECONCILIATION']);
  assert.deepEqual(result.summary.activePayment, { id: result.payment.id, code: result.payment.code, status: 'NEEDS_RECONCILIATION' });
  assert.equal(env.flag.value, false);
  const next = env.tableOrder(2);
  assert.equal(env.payments.payCash(next.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }).payment.status, 'CONFIRMED');
});

test('P8 a QR request creates one pending transfer of the due amount on the creating shift, with content and image', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const requestId = env.id();
  const result = qrResultSchema.parse(env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId }));
  assert.deepEqual([result.payment.status, result.payment.method, result.payment.amount, result.payment.shift.id], ['PENDING', 'BANK_TRANSFER', 115_000, 1]);
  assert.ok(result.qr.transferContent.includes(order.code));
  assert.equal(result.payment.transferContent, result.qr.transferContent);
  assert.ok(result.qr.imageDataUrl.startsWith('data:image/svg+xml'));
  assert.equal(result.summary.paymentState, 'AWAITING_BANK');
  assert.equal(env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId }).payment.id, result.payment.id);
  assert.equal(env.state.payments.length, 1);
  assert.equal(env.payments.getPayment(result.payment.id).qr?.transferContent, result.qr.transferContent);
});

test('P9 the payment store has no operation that confirms a transfer; only the bank webhook does', () => {
  const env = setupPayments();
  assert.deepEqual(Object.keys(env.payments).sort(), ['cancelPayment', 'getPayment', 'getPaymentSummary', 'payCash', 'recheckPayment', 'requestQr']);
});

test('P12 cancelling a pending QR allows cash; a settled request cannot be cancelled', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const qr = env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
  const cancelled = env.payments.cancelPayment(qr.payment.id, { requestId: env.id() });
  assert.deepEqual([cancelled.payment.status, cancelled.summary.paymentState, cancelled.summary.allowedActions], ['CANCELLED', 'UNPAID', ['PAY_CASH', 'PAY_QR']]);
  assert.equal(env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }).payment.status, 'CONFIRMED');

  const other = env.tableOrder(2);
  const confirmed = env.payments.requestQr(other.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.simulateBankEvent(other.id, 'EXACT');
  rejects(() => env.payments.cancelPayment(confirmed.payment.id, { requestId: env.id() }), 'PAYMENT_ALREADY_SETTLED');
  const third = env.tableOrder(3);
  const mismatch = env.payments.requestQr(third.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.simulateBankEvent(third.id, 'WRONG_AMOUNT');
  rejects(() => env.payments.cancelPayment(mismatch.payment.id, { requestId: env.id() }), 'PAYMENT_ALREADY_SETTLED');
  rejects(() => env.payments.getPayment(999), 'PAYMENT_NOT_FOUND');
});

test('P15 recheck settles a 4a collection once on the same collection; mismatches are not recheckable', () => {
  const env = setupPayments('10:00', { failFlag: true });
  const order = env.tableOrder();
  const failed = env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() });
  const rechecked = env.payments.recheckPayment(failed.payment.id, { requestId: env.id() });
  assert.deepEqual([rechecked.payment.id, rechecked.payment.status, rechecked.payment.reconciliationReason, rechecked.summary.paymentState], [failed.payment.id, 'CONFIRMED', null, 'PAID']);
  assert.equal(env.state.payments.length, 1);
  rejects(() => env.payments.recheckPayment(failed.payment.id, { requestId: env.id() }), 'PAYMENT_NOT_RECHECKABLE');

  const other = env.tableOrder(2);
  const qr = env.payments.requestQr(other.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.simulateBankEvent(other.id, 'WRONG_AMOUNT');
  const before = dump(env);
  rejects(() => env.payments.recheckPayment(qr.payment.id, { requestId: env.id() }), 'PAYMENT_NOT_RECHECKABLE');
  assert.equal(dump(env), before);
});

test('P15 a transfer that arrived without a shift is rechecked only when a shift is open, and settles on it', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const qr = env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.simulateBankEvent(order.id, 'NO_OPEN_SHIFT');
  assert.deepEqual([env.payments.getPayment(qr.payment.id).payment.reconciliationReason, env.payments.getPayment(qr.payment.id).payment.shift.id], ['NO_OPEN_SHIFT', 1]);
  rejects(() => env.payments.recheckPayment(qr.payment.id, { requestId: env.id() }), 'SHIFT_NOT_OPEN');
  env.bank.simulateBankEvent(order.id, 'REOPEN_SHIFT');
  const settled = env.payments.recheckPayment(qr.payment.id, { requestId: env.id() });
  assert.deepEqual([settled.payment.status, settled.payment.shift], ['CONFIRMED', { id: 2, code: 'Ca 02' }]);
});
