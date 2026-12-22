import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

// One shift state behind every gate (docs/refunds-and-shifts.md S1, S13), on the store factories
// and on the composed fixture backend.

const { setupPayments, dump, rejects, rentalSeed, at } = await import('./support/payment-fixture.ts');
const { resetFixtureBackend, simulateRequest } = await import('../src/features/room-bookings/api/fixture-backend.ts');
const { fixtureShiftStorageKey } = await import('../src/features/shifts/fixture.ts');

/** Runs `run` with the demo flag in a fake session storage, as a browser tab would have it. */
async function withShiftFlag(value: string, run: () => Promise<void>) {
  const items = new Map([[fixtureShiftStorageKey, value]]);
  const sessionStorage = { getItem: (key: string) => items.get(key) ?? null, removeItem: (key: string) => { items.delete(key); } };
  Object.defineProperty(globalThis, 'window', { value: { sessionStorage }, configurable: true });
  try {
    resetFixtureBackend(() => new Date(at('10:10')));
    await run();
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
}

test('S13 closing the one shift blocks POS, cash and QR together, and opening the next unblocks them', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  env.pos.shift.close({ countedCash: 0, explanation: null });
  const before = dump(env);
  rejects(() => env.orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 2 }, lines: [env.line('Trà đào')], requestId: env.id() }), 'SHIFT_NOT_OPEN');
  rejects(() => env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }), 'SHIFT_NOT_OPEN');
  rejects(() => env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() }), 'SHIFT_NOT_OPEN');
  assert.deepEqual([env.orders.getCurrentShift().shift, env.room.shift.isOpen(), env.room.shift.currentId()], [null, false, null]);
  assert.equal(dump(env), before);
  env.pos.shift.open({ topUp: 0 });
  assert.deepEqual([env.room.shift.isOpen(), env.room.shift.currentId()], [true, 2]);
  assert.deepEqual(env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }).payment.shift, { id: 2, code: 'Ca 02' });
});

test('S13 preparation and receipts work without an open shift', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  const { payment } = env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  env.pos.shift.close({ countedCash: 115_000, explanation: null });
  assert.equal(env.preparation.prepareItems(order.id, { operationId: 'prepare', all: true, throughOrderItemId: order.items.at(-1)!.id }).order.pendingUnits, 0);
  assert.equal(env.receipts.issueReceipt(payment.id, { channel: 'VIEW', requestId: env.id() }).receipt.shift.id, 1);
});

test('S13 a checkout or transfer that must create an order is refused without a shift, and changes nothing', () => {
  const env = setupPayments('10:00', { shiftOpen: false, seed: { rentals: [rentalSeed()] } });
  const before = dump(env);
  rejects(() => env.rentals.checkOut(1), 'SHIFT_NOT_OPEN');
  rejects(() => env.rentals.moveRental(1, { roomId: 4 }), 'SHIFT_NOT_OPEN');
  assert.equal(dump(env), before);
  assert.ok(env.rentals.checkoutPreview(1).total > 0); // looking at the charge still works
  env.pos.shift.open({ topUp: 0 });
  const { order } = env.rentals.checkOut(1);
  assert.equal(env.orders.getOrder(order!.id).shiftId, 1); // the order belongs to the shift that created it
});

test('S13 a checkout or transfer onto the rental\'s open order works without a shift', () => {
  for (const action of ['checkOut', 'move'] as const) {
    const env = setupPayments('10:00', { seed: { rentals: [rentalSeed()] } });
    const { order } = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Trà đào')], requestId: env.id() });
    env.pos.shift.close({ countedCash: 0, explanation: null });
    const result = action === 'checkOut' ? env.rentals.checkOut(1) : env.rentals.moveRental(1, { roomId: 4 }).to;
    assert.equal(result.order?.id, order.id, action);
    // A repeated checkout stays idempotent (R15), also without a shift.
    if (action === 'checkOut') assert.equal(env.rentals.checkOut(1).id, 1);
  }
});

test('S13 a locked order cannot take the room charge, so its checkout needs a shift', () => {
  const env = setupPayments('10:00', { seed: { rentals: [rentalSeed()] } });
  const { order } = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Trà đào')], requestId: env.id() });
  env.payments.requestQr(order.id, { expectedAmount: env.due(order.id), requestId: env.id() });
  env.pos.shift.close({ countedCash: 0, explanation: null });
  const before = dump(env);
  rejects(() => env.rentals.checkOut(1), 'SHIFT_NOT_OPEN');
  assert.equal(dump(env), before);
});

test('S1 only one shift can be open: the state refuses a second one and a close without one', () => {
  const env = setupPayments();
  assert.throws(() => env.pos.shift.open({ topUp: 0 }));
  env.pos.shift.close({ countedCash: 200_000, explanation: null });
  assert.throws(() => env.pos.shift.close({ countedCash: 0, explanation: null }));
  const next = env.pos.shift.open({ topUp: 50_000 });
  assert.deepEqual([next.id, next.previousShiftId, next.handoverCash, env.pos.shift.openingCashOf(next)], [2, 1, 200_000, 250_000]);
  assert.deepEqual([env.pos.shift.latest?.id, env.pos.shift.latestClosed?.id, env.pos.shift.shifts.length], [2, 1, 2]);
});

test('the bank demo events close and reopen the shared shift instead of replacing it', () => {
  const env = setupPayments();
  const order = env.tableOrder();
  env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.simulateBankEvent(order.id, 'NO_OPEN_SHIFT');
  assert.deepEqual([env.pos.shift.current, env.pos.shift.latestClosed?.id], [null, 1]);
  // The demo closes with what the drawer should hold, and keeps the open work like a real closing.
  assert.deepEqual(env.pos.shift.latestClosed?.closing?.backlog.map((entry) => entry.kind), ['ORDER', 'PAYMENT']);
  env.bank.simulateBankEvent(order.id, 'REOPEN_SHIFT');
  env.bank.simulateBankEvent(order.id, 'REOPEN_SHIFT'); // already open: nothing happens
  assert.deepEqual([env.pos.shift.current?.id, env.pos.shift.current?.previousShiftId, env.pos.shift.shifts.length], [2, 1, 2]);
});

test('the person who opens a shift is the signed-in account', () => {
  const env = setupPayments('10:00', { account: () => ({ id: 7, name: 'Trần Hà' }) });
  assert.deepEqual([env.pos.shift.current?.employeeId, env.orders.getCurrentShift().shift?.employeeName], [7, 'Trần Hà']);
});

test('the composed backend opens on shift 2 and puts the seeded orders and collections in it', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  assert.equal((await simulateRequest((backend) => backend.getCurrentShift())).shift?.id, 2);
  const contexts = await simulateRequest((backend) => backend.getServiceContexts());
  const open = contexts.tables.find((table) => table.code === 'B01')!.openOrder!;
  assert.equal((await simulateRequest((backend) => backend.getOrder(open.id))).shiftId, 2);
});

test('demo flag "closed": the seeded data exists and no shift is open', async () => {
  await withShiftFlag('closed', async () => {
    assert.equal((await simulateRequest((backend) => backend.getCurrentShift())).shift, null);
    const contexts = await simulateRequest((backend) => backend.getServiceContexts());
    assert.ok(contexts.tables.some((table) => table.openOrder !== null));
    const closed = (await simulateRequest((backend) => backend.getLatestClosedShift())).shift!;
    assert.deepEqual([closed.id, closed.difference, closed.cash.opening], [2, 0, 500_000]);
    assert.ok(closed.cash.cashCollected > 0 && closed.backlog.length > 0);
  });
});

test('demo flag "none": no shift, order or collection exists, and bookings stay', async () => {
  await withShiftFlag('none', async () => {
    assert.equal((await simulateRequest((backend) => backend.getCurrentShift())).shift, null);
    const contexts = await simulateRequest((backend) => backend.getServiceContexts());
    assert.equal(contexts.tables.some((table) => table.hasOrderHistory || table.occupancy === 'OCCUPIED'), false);
    assert.equal(contexts.rentals.every((rental) => rental.openOrder === null), true);
    assert.deepEqual(await simulateRequest((backend) => backend.getLatestClosedShift()), { shift: null });
  });
});

test('S13/F1 refund requests and approvals work without an open shift; only the execution needs one', async () => {
  await withShiftFlag('closed', async () => {
    const page = await simulateRequest((backend) => backend.getRefundRequests({ scope: 'approve', status: 'ALL', search: '', page: 1, pageSize: 20 }));
    const pending = page.items.find((item) => item.status === 'PENDING_APPROVAL')!;
    const approved = await simulateRequest((backend) => backend.approveRefund(pending.id, { basis: 'Đúng quy định', requestId: 'no-shift-approve' }));
    assert.equal(approved.status, 'APPROVED');
    await assert.rejects(simulateRequest((backend) => backend.executeRefund(pending.id, { method: 'CASH', requestId: 'no-shift-execute' })), { code: 'SHIFT_NOT_OPEN' });
    // The closed shift kept the seeded cash refund in its drawer.
    const closed = (await simulateRequest((backend) => backend.getLatestClosedShift())).shift!;
    assert.equal(closed.cash.cashRefunded, 20_000);
    assert.ok(closed.backlog.some((entry) => entry.kind === 'REFUND'));
  });
});

test('S13 (D22) check-in and walk-in need an open shift; a refusal writes nothing', () => {
  const booking = {
    id: 1, roomId: 1, contactName: 'Nguyễn Minh Anh', phone: '090 123 4567', email: null, channel: 'STAFF_ASSISTED' as const,
    guestCount: 2, start: at('10:00'), end: at('12:00'), status: 'HELD' as const,
  };
  const walkIn = { roomId: 8, contactName: 'Khách lẻ Hùng', phone: '0912345678', guestCount: 2, expectedCheckoutAt: at('11:00') };
  const env = setupPayments('10:00', { shiftOpen: false, seed: { bookings: [booking] } });
  const before = [dump(env), JSON.stringify(env.room.bookings)];
  rejects(() => env.rentals.checkIn(1, { guestCount: 2 }), 'SHIFT_NOT_OPEN');
  rejects(() => env.rentals.walkIn(walkIn), 'SHIFT_NOT_OPEN');
  assert.deepEqual([dump(env), JSON.stringify(env.room.bookings)], before);
  env.pos.shift.open({ topUp: 0 });
  assert.equal(env.rentals.checkIn(1, { guestCount: 2 }).status, 'IN_USE');
  assert.equal(env.rentals.walkIn(walkIn).status, 'IN_USE');
});
