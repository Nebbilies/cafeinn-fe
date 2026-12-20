import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

// Shift rules S1–S12, S15 and W1 of docs/refunds-and-shifts.md on the store factories.

const { setupPayments, dump, rejects, rentalSeed, at } = await import('./support/payment-fixture.ts');
const { backlogEntrySchema, closedShiftSchema, closingPreviewSchema, openingPreviewSchema } = await import('../src/features/shifts/schemas/shift.schema.ts');
const { currentShiftSchema } = await import('../src/features/orders/schemas/order.schema.ts');
const { reconciliationReasonSchema } = await import('../src/features/payments/schemas/payment.schema.ts');

type Env = ReturnType<typeof setupPayments>;

/** Closes the open shift as the form would: what it showed, and the whole list confirmed. */
function closeInput(env: Env, overrides: Partial<Parameters<Env['shifts']['closeShift']>[1]> = {}) {
  const preview = env.shifts.getClosingPreview();
  return {
    countedCash: preview.cash.expected, explanation: null, expectedCash: preview.cash.expected,
    backlogKeys: preview.backlog.map((entry) => entry.key), requestId: env.id(), ...overrides,
  };
}
const payCash = (env: Env, orderId: number, cashReceived = 200_000) =>
  env.payments.payCash(orderId, { expectedAmount: env.due(orderId), cashReceived, requestId: env.id() });

test('S3 the first shift opens with a handover of 0 plus the top-up', () => {
  const env = setupPayments('07:00', { shiftOpen: false, account: () => ({ id: 7, name: 'Trần Hà' }) });
  const preview = openingPreviewSchema.parse(env.shifts.getOpeningPreview());
  assert.deepEqual([preview.previous, preview.handoverCash, preview.backlog], [null, 0, []]);
  const opened = currentShiftSchema.parse(env.shifts.openShift({ previousShiftId: null, topUp: 500_000, requestId: env.id() }));
  assert.deepEqual(opened.shift, { id: 1, code: 'Ca 01', openedAt: env.room.nowIso(), employeeName: 'Trần Hà', openingCash: 500_000 });
  assert.deepEqual(env.orders.getCurrentShift(), opened);
});

test('S3 the next shift opens with the counted cash, not the expected cash, plus the top-up', () => {
  const env = setupPayments();
  payCash(env, env.tableOrder().id);
  env.shifts.closeShift(1, closeInput(env, { countedCash: 110_000, explanation: 'Trả nhầm tiền thừa' }));
  assert.deepEqual([env.shifts.getOpeningPreview().previous?.id, env.shifts.getOpeningPreview().handoverCash], [1, 110_000]);
  assert.equal(env.shifts.openShift({ previousShiftId: 1, topUp: 100_000, requestId: env.id() }).shift?.openingCash, 210_000);
});

test('S3 a negative or fractional top-up is refused and nothing changes', () => {
  const env = setupPayments('07:00', { shiftOpen: false });
  const before = dump(env);
  for (const topUp of [-1, 0.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
    rejects(() => env.shifts.openShift({ previousShiftId: null, topUp, requestId: env.id() }), 'INVALID_INPUT');
  }
  rejects(() => env.shifts.openShift({ previousShiftId: null, topUp: 0, requestId: '' }), 'INVALID_INPUT');
  assert.equal(dump(env), before);
});

test('S1/S4 of two simultaneous openings only the first opens a shift; the second gets that shift', () => {
  const env = setupPayments('07:00', { shiftOpen: false });
  const first = env.shifts.openShift({ previousShiftId: null, topUp: 0, requestId: 'cashier-a' });
  const before = dump(env);
  rejects(() => env.shifts.openShift({ previousShiftId: null, topUp: 50_000, requestId: 'cashier-b' }), 'SHIFT_ALREADY_OPEN', { current: first.shift });
  rejects(() => env.shifts.getOpeningPreview(), 'SHIFT_ALREADY_OPEN', { current: first.shift });
  assert.equal(dump(env), before);
});

test('S4 opening after another shift was closed meanwhile is refused with the new handover', () => {
  const env = setupPayments();
  env.shifts.closeShift(1, closeInput(env));
  env.shifts.openShift({ previousShiftId: 1, topUp: 300_000, requestId: env.id() });
  env.shifts.closeShift(2, closeInput(env));
  const before = dump(env);
  rejects(() => env.shifts.openShift({ previousShiftId: 1, topUp: 0, requestId: env.id() }), 'SHIFT_HANDOVER_CHANGED', { openingPreview: env.shifts.getOpeningPreview() });
  assert.equal(env.shifts.getOpeningPreview().handoverCash, 300_000);
  assert.equal(dump(env), before);
});

test('S2 reading never opens a shift, and opening copies no order or collection', () => {
  const env = setupPayments();
  payCash(env, env.tableOrder().id);
  env.tableOrder(2);
  env.shifts.closeShift(1, closeInput(env));
  const before = dump(env);
  env.shifts.getOpeningPreview();
  env.shifts.getLatestClosedShift();
  env.orders.getCurrentShift();
  assert.equal(dump(env), before);
  const counts = [env.room.orders.length, env.state.payments.length];
  env.shifts.openShift({ previousShiftId: 1, topUp: 0, requestId: env.id() });
  assert.deepEqual([env.room.orders.length, env.state.payments.length], counts);
  assert.deepEqual([env.shifts.getClosingPreview().cash.cashCollected, env.shifts.getClosingPreview().cash.collectionCount], [0, 0]);
});

test('S5/S6 expected cash counts cash only, with a 4a collection on its own row', () => {
  const env = setupPayments('07:00', { shiftOpen: false });
  env.shifts.openShift({ previousShiftId: null, topUp: 500_000, requestId: env.id() });
  payCash(env, env.tableOrder(1).id);
  const transfer = env.tableOrder(2);
  env.payments.requestQr(transfer.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.simulateBankEvent(transfer.id, 'EXACT');
  env.flag.value = true;
  const stuck = payCash(env, env.tableOrder(3, true).id);
  const expected = {
    opening: 500_000, cashCollected: 290_000, cashInReconciliation: 175_000, cashRefunded: 0, expected: 790_000,
    transferCollected: 115_000, transferRefunded: 0, collectionCount: 3,
  };
  assert.deepEqual(closingPreviewSchema.parse(env.shifts.getClosingPreview()).cash, expected);
  // S6: settling it in the same shift moves it off its own row; the drawer does not change.
  env.payments.recheckPayment(stuck.payment.id, { requestId: env.id() });
  assert.deepEqual(env.shifts.getClosingPreview().cash, { ...expected, cashInReconciliation: 0 });
});

test('S6/S12 settling a 4a collection after its shift closed changes neither shift', () => {
  const env = setupPayments();
  env.flag.value = true;
  const stuck = payCash(env, env.tableOrder().id);
  const closed = env.shifts.closeShift(1, closeInput(env));
  env.shifts.openShift({ previousShiftId: 1, topUp: 0, requestId: env.id() });
  assert.equal(env.payments.recheckPayment(stuck.payment.id, { requestId: env.id() }).payment.shift.id, 1);
  assert.deepEqual(env.shifts.getClosingPreview().cash.cashCollected, 0);
  env.shifts.closeShift(2, closeInput(env));
  assert.equal(closed.cash.expected, 115_000);
  assert.equal(env.pos.shift.shifts[0].closing?.cash.cashInReconciliation, 115_000);
});

test('S7 the backlog lists open orders, paid orders still being prepared, rentals and money in progress', () => {
  const env = setupPayments('10:00', { seed: {
    bookings: [{ id: 5, roomId: 2, contactName: 'An', phone: '090', email: null, guestCount: 2, channel: 'ONLINE', status: 'HELD', start: at('14:00'), end: at('16:00') }] as never,
    rentals: [
      rentalSeed(),
      rentalSeed({ id: 2, roomId: 4, checkedOutAt: at('09:30'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 90, billableMinutes: 90, amount: 120_000 }, orderId: 1 }),
      rentalSeed({ id: 3, roomId: 5, checkedOutAt: at('09:00'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 }, orderId: 2, readyConfirmedAt: at('09:10') }),
    ],
    orders: [
      { id: 1, rentalIds: [2], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0 },
      { id: 2, rentalIds: [3], status: 'PAID', itemsAmount: 0, pendingItems: 0, paidAmount: 80_000 },
    ],
  } });
  const unpaid = env.tableOrder(1, true);
  const cooking = env.tableOrder(2);
  payCash(env, cooking.id);
  const done = env.tableOrder(3);
  payCash(env, done.id);
  env.preparation.prepareItems(done.id, { operationId: 'done', all: true, throughOrderItemId: done.items.at(-1)!.id });
  const qrOrder = env.tableOrder(4);
  const qr = env.payments.requestQr(qrOrder.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.receiveTransfer({ bankTxnId: 'FT-X', content: 'sai nội dung', amount: 90_000 });

  const backlog = closingPreviewSchema.parse(env.shifts.getClosingPreview()).backlog;
  const rows = backlog.map((entry) => [entry.key, entry.code, entry.location, entry.paid, entry.due, entry.pendingUnits, entry.state, entry.order?.code ?? null]);
  const ref = (id: number) => env.orders.getOrder(id).code;
  assert.deepEqual(rows, [
    ['ORDER:1', 'DH001', 'P04 · ' + env.room.roomById(4)!.name, 0, 120_000, 0, 'UNPAID', 'DH001'],
    [`ORDER:${unpaid.id}`, ref(unpaid.id), 'B01', 0, 175_000, 3, 'UNPAID', ref(unpaid.id)],
    [`ORDER:${cooking.id}`, ref(cooking.id), 'B02', 115_000, 0, 3, 'PAID', ref(cooking.id)],
    [`ORDER:${qrOrder.id}`, ref(qrOrder.id), 'B04', 0, 115_000, 3, 'AWAITING_BANK', ref(qrOrder.id)],
    ['RENTAL:1', 'P01', 'P01 · ' + env.room.roomById(1)!.name, 0, 0, 0, 'IN_USE', null],
    ['RENTAL:2', 'P04', 'P04 · ' + env.room.roomById(4)!.name, 0, 0, 0, 'CHECKED_OUT', 'DH001'],
    [`PAYMENT:${qr.payment.id}`, qr.payment.code, 'B04', 0, 115_000, 0, 'PENDING', ref(qrOrder.id)],
    [`PAYMENT:${qr.payment.id + 1}`, 'GD004', null, 90_000, 0, 0, 'REFERENCE_MISMATCH', null],
  ]);
  for (const reason of reconciliationReasonSchema.options) assert.ok(backlogEntrySchema.safeParse({ ...backlog.at(-1), state: reason }).success, reason);
  assert.equal(backlogEntrySchema.safeParse({ ...backlog[0], state: 'LATE_PAYMENT' }).success, false); // a state belongs to its kind
});

test('S8 closing needs a counted amount and every unfinished item confirmed', () => {
  const env = setupPayments();
  const first = env.tableOrder(1);
  const input = closeInput(env);
  env.tableOrder(2); // arrives after the form was loaded
  const before = dump(env);
  rejects(() => env.shifts.closeShift(1, input), 'BACKLOG_NOT_CONFIRMED', { closingPreview: env.shifts.getClosingPreview() });
  for (const countedCash of [-1, 1.5, Number.NaN]) rejects(() => env.shifts.closeShift(1, closeInput(env, { countedCash })), 'INVALID_INPUT');
  assert.equal(dump(env), before);
  // An item that was finished meanwhile does not block: it is simply no longer in the list.
  const closed = closedShiftSchema.parse(env.shifts.closeShift(1, closeInput(env, { countedCash: 0, backlogKeys: [...closeInput(env).backlogKeys, 'ORDER:999'] })));
  assert.deepEqual([closed.countedCash, closed.backlog.length, closed.backlog[0].targetId], [0, 2, first.id]);
});

test('S9 a difference in either direction needs an explanation; none is needed at 0', () => {
  for (const difference of [-5_000, 5_000]) {
    const env = setupPayments();
    payCash(env, env.tableOrder().id);
    const before = dump(env);
    for (const explanation of [null, '', '   ']) {
      rejects(() => env.shifts.closeShift(1, closeInput(env, { countedCash: 115_000 + difference, explanation })), 'EXPLANATION_REQUIRED');
    }
    rejects(() => env.shifts.closeShift(1, closeInput(env, { countedCash: 115_000 + difference, explanation: 'x'.repeat(256) })), 'INVALID_INPUT');
    assert.equal(dump(env), before);
    const closed = env.shifts.closeShift(1, closeInput(env, { countedCash: 115_000 + difference, explanation: '  Trả nhầm tiền thừa  ' }));
    assert.deepEqual([closed.difference, closed.explanation, closed.cash.expected, closed.countedCash], [difference, 'Trả nhầm tiền thừa', 115_000, 115_000 + difference]);
  }
  const even = setupPayments();
  assert.deepEqual([even.shifts.closeShift(1, closeInput(even)).difference, even.pos.shift.latestClosed?.closing?.explanation], [0, null]);
});

test('S10 a collection between the form and the confirmation is reported, not closed over', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const input = closeInput(env);
  payCash(env, order.id);
  const before = dump(env);
  rejects(() => env.shifts.closeShift(1, input), 'SHIFT_TOTALS_CHANGED', { closingPreview: env.shifts.getClosingPreview() });
  assert.equal(dump(env), before);
});

test('S11 a failed close leaves the shift open and unchanged, and the same request can be retried', () => {
  const env = setupPayments();
  payCash(env, env.tableOrder().id);
  env.closeFails.value = true;
  const input = closeInput(env);
  const before = dump(env);
  rejects(() => env.shifts.closeShift(1, input), 'SHIFT_CLOSE_FAILED');
  assert.equal(dump(env), before);
  assert.equal(env.orders.getCurrentShift().shift?.id, 1);
  assert.equal(env.shifts.closeShift(1, input).id, 1);
  assert.equal(env.orders.getCurrentShift().shift, null);
});

test('S12 a collection keeps its shift after the next one opens, and a closed shift cannot be closed again', () => {
  const env = setupPayments();
  const { payment } = payCash(env, env.tableOrder().id);
  env.shifts.closeShift(1, closeInput(env));
  rejects(() => env.shifts.getClosingPreview(), 'SHIFT_NOT_OPEN');
  env.shifts.openShift({ previousShiftId: 1, topUp: 0, requestId: env.id() });
  const before = dump(env);
  rejects(() => env.shifts.closeShift(1, closeInput(env)), 'SHIFT_ALREADY_CLOSED');
  assert.equal(dump(env), before);
  assert.equal(env.payments.getPayment(payment.id).payment.shift.id, 1);
  assert.deepEqual([env.shifts.getClosingPreview().cash.opening, env.shifts.getClosingPreview().cash.cashCollected], [115_000, 0]);
});

test('S15 a pending QR does not block closing and stays in the closed shift\'s list', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const qr = env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
  const closed = env.shifts.closeShift(1, closeInput(env));
  assert.ok(closed.backlog.some((entry) => entry.key === `PAYMENT:${qr.payment.id}`));
  env.bank.simulateBankEvent(order.id, 'EXACT'); // arrives with no open shift
  assert.equal(env.payments.getPayment(qr.payment.id).payment.reconciliationReason, 'NO_OPEN_SHIFT');
  assert.deepEqual(env.shifts.getLatestClosedShift().shift, closed); // the record stays as closed
});

test('W1 a repeated request id returns the stored result; the same id for another target is refused', () => {
  const env = setupPayments();
  const input = closeInput(env);
  const closed = env.shifts.closeShift(1, input);
  assert.deepEqual(env.shifts.closeShift(1, input), closed);
  const opening = { previousShiftId: 1, topUp: 20_000, requestId: 'open-2' };
  const opened = env.shifts.openShift(opening);
  assert.deepEqual(env.shifts.openShift(opening), opened);
  assert.equal(env.pos.shift.shifts.length, 2);
  rejects(() => env.shifts.openShift({ ...opening, previousShiftId: 2 }), 'INVALID_INPUT');
  rejects(() => env.shifts.closeShift(2, input), 'INVALID_INPUT');
});
