import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { createFixtureState } = await import('../src/features/room-bookings/api/room-fixture-state.ts');
const { fixtureRooms } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { createPosFixtureState } = await import('../src/features/orders/api/pos-fixture-state.ts');
const { createOrderStore } = await import('../src/features/orders/api/order-store.ts');
const { createPreparationStore } = await import('../src/features/orders/api/preparation-store.ts');
const { OrderError } = await import('../src/features/orders/api/order-error.ts');
const { preparationOrderSchema, preparationQueueSchema } = await import('../src/features/orders/schemas/preparation.schema.ts');

const today = '2026-12-05';
const at = (time: string, date = today) => toInstant(date, parseTime(time));

function setup(time = '10:00', { shiftOpen = true } = {}) {
  const clock = { value: new Date(at(time)) };
  const room = createFixtureState({ now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [], orders: [] } });
  const pos = createPosFixtureState(room, { shiftOpen });
  const orders = createOrderStore(pos);
  const queue = createPreparationStore(pos);
  const set = (value: string, date = today) => { clock.value = new Date(at(value, date)); };
  const line = (name: string, quantity = 1) => ({ menuItemId: pos.menuItems.find((item) => item.name === name)!.id, quantity, notes: null });
  let request = 0;
  const id = () => `op-${++request}`;
  const place = (tableId: number, lines: ReturnType<typeof line>[]) => orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId }, lines, requestId: id() }).order;
  const pending = (search = '', serviceType: 'DINE_IN' | 'STUDY_ROOM' | 'TAKEAWAY' | null = null) => queue.getPreparationQueue({ tab: 'pending', search, serviceType });
  const done = () => queue.getPreparationQueue({ tab: 'prepared', search: '', serviceType: null });
  return { room, pos, orders, queue, set, line, id, place, pending, done };
}

function rejects(action: () => unknown, code: string, details: Record<string, unknown> = {}) {
  assert.throws(action, (error: unknown) => {
    if (!(error instanceof OrderError) || error.code !== code) return false;
    for (const [key, value] of Object.entries(details)) assert.equal((error as unknown as Record<string, unknown>)[key], value);
    return true;
  });
}

test('remaining = ordered − prepared − cancelled; invalid quantities are rejected and nothing changes', () => {
  const env = setup();
  const order = env.place(1, [env.line('Cà phê sữa', 3)]);
  const item = order.items[0];
  env.pos.lines.find((line) => line.id === item.id)!.cancelledQuantity = 1; // BL-062, read-only here
  const detail = env.queue.getPreparationOrder(order.id).items[0];
  assert.deepEqual([detail.quantity, detail.preparedQuantity, detail.cancelledQuantity, detail.remainingQuantity], [3, 0, 1, 2]);
  const before = JSON.stringify(env.pos.lines);
  for (const quantity of [0, -1, 1.5, 3]) {
    rejects(() => env.queue.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: item.id, quantity }] }), 'PREPARE_QUANTITY_INVALID', { orderItemId: item.id, remainingQuantity: 2 });
  }
  rejects(() => env.queue.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: item.id, quantity: 1 }, { orderItemId: item.id, quantity: 2 }] }), 'PREPARE_QUANTITY_INVALID');
  rejects(() => env.queue.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: 999, quantity: 1 }] }), 'ORDER_ITEM_NOT_FOUND');
  rejects(() => env.queue.prepareItems(order.id, { operationId: env.id(), lines: [] }), 'INVALID_INPUT');
  rejects(() => env.queue.prepareItems(order.id, { operationId: '', all: true, throughOrderItemId: item.id }), 'INVALID_INPUT');
  rejects(() => env.queue.prepareItems(999, { operationId: env.id(), all: true, throughOrderItemId: item.id }), 'PREPARATION_ORDER_NOT_FOUND');
  assert.equal(JSON.stringify(env.pos.lines), before);
  const result = env.queue.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: item.id, quantity: 2 }] });
  const after = result.order.items[0];
  assert.deepEqual([after.preparedQuantity, after.cancelledQuantity, after.remainingQuantity, after.status], [2, 1, 0, 'PREPARED']);
  rejects(() => env.queue.prepareItems(order.id, { operationId: env.id(), all: true, throughOrderItemId: order.items.at(-1)!.id }), 'PREPARE_QUANTITY_INVALID'); // nothing left
  assert.ok(preparationOrderSchema.safeParse(result.order).success);
});

test('R14 prepare-all touches only the selected order: not another order of the same table, nor cancelled units', () => {
  const env = setup();
  const first = env.place(1, [env.line('Cà phê sữa', 2), env.line('Trà đào', 3)]);
  env.pos.lines.find((line) => line.id === first.items[1].id)!.cancelledQuantity = 1;
  const other = env.place(2, [env.line('Bạc xỉu', 2)]);
  // The same table gets a second order after the first one is paid (R7).
  Object.assign(env.room.orders.find((order) => order.id === first.id)!, { status: 'PAID', paidAmount: 1 });
  const sameTable = env.place(1, [env.line('Cà phê đen', 1)]);
  assert.notEqual(sameTable.id, first.id);
  const others = JSON.stringify(env.pos.lines.filter((line) => line.orderId !== first.id));
  const result = env.queue.prepareItems(first.id, { operationId: env.id(), all: true, throughOrderItemId: first.items.at(-1)!.id });
  assert.deepEqual(result.order.items.map((item) => [item.preparedQuantity, item.cancelledQuantity, item.remainingQuantity]), [[2, 0, 0], [2, 1, 0]]);
  assert.equal(JSON.stringify(env.pos.lines.filter((line) => line.orderId !== first.id)), others);
  assert.deepEqual(env.pending().items.map((item) => item.orderId), [other.id, sameTable.id]);
});

test('bulk preparation leaves an add-on that arrived after the detail was shown', () => {
  const env = setup();
  const first = env.place(1, [env.line('Cà phê sữa', 2)]);
  const latest = env.place(1, [env.line('Trà đào')]);
  const other = env.place(2, [env.line('Bạc xỉu')]);
  const body = { operationId: env.id(), all: true, throughOrderItemId: first.items[0].id } as const;
  const otherCutoff = { ...body, throughOrderItemId: other.items[0].id };
  rejects(() => env.queue.prepareItems(first.id, otherCutoff), 'PREPARATION_CHANGED');
  const result = env.queue.prepareItems(first.id, body);
  assert.deepEqual(result.order.items.map((item) => item.remainingQuantity), [0, 1]);
  assert.equal(env.queue.prepareItems(first.id, body).alreadyProcessed, true);
  rejects(() => env.queue.prepareItems(first.id, { ...body, throughOrderItemId: latest.items[1].id }), 'PREPARATION_OPERATION_CONFLICT');
  assert.equal(env.queue.getPreparationOrder(first.id).items[1].preparedQuantity, 0);
});

test('R15 a repeated operation id returns the stored result and counts once (by line and all)', () => {
  const env = setup();
  const order = env.place(1, [env.line('Cà phê sữa', 3), env.line('Trà đào', 1)]);
  const byLine = { operationId: 'same-line', lines: [{ orderItemId: order.items[0].id, quantity: 1 }] };
  assert.equal(env.queue.prepareItems(order.id, byLine).alreadyProcessed, false);
  const repeated = env.queue.prepareItems(order.id, byLine);
  assert.deepEqual([repeated.alreadyProcessed, repeated.order.items[0].preparedQuantity], [true, 1]);
  const all = { operationId: 'same-all', all: true, throughOrderItemId: order.items.at(-1)!.id } as const;
  env.queue.prepareItems(order.id, all);
  const again = env.queue.prepareItems(order.id, all);
  assert.deepEqual([again.alreadyProcessed, again.order.items.map((item) => item.preparedQuantity)], [true, [3, 1]]);
  assert.equal(env.pos.audit.filter((entry) => entry.action === 'ITEM_PREPARED').length, 3);
});

test('R15 a replay returns the stored result of that operation, not the order as it is now', () => {
  const env = setup();
  const order = env.place(1, [env.line('Cà phê sữa', 3)]);
  const item = order.items[0].id;
  const a = env.queue.prepareItems(order.id, { operationId: 'op-a', lines: [{ orderItemId: item, quantity: 1 }] });
  env.queue.prepareItems(order.id, { operationId: 'op-b', lines: [{ orderItemId: item, quantity: 1 }] });
  const replay = env.queue.prepareItems(order.id, { operationId: 'op-a', lines: [{ orderItemId: item, quantity: 1 }] });
  assert.equal(replay.alreadyProcessed, true);
  assert.deepEqual(replay.order, a.order);
  assert.deepEqual([replay.order.items[0].preparedQuantity, replay.order.items[0].remainingQuantity], [1, 2]);
  assert.equal(env.queue.getPreparationOrder(order.id).items[0].preparedQuantity, 2); // counted once each
});

test('R12/D19 an order leaves "Chưa làm" when nothing remains and shows in today\'s "Đã làm"', () => {
  const env = setup();
  const order = env.place(1, [env.line('Cà phê sữa', 2)]);
  assert.deepEqual([env.pending().counts, env.pending().items.map((item) => item.orderId)], [{ pending: 1, prepared: 0 }, [order.id]]);
  env.queue.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: order.items[0].id, quantity: 1 }] });
  assert.equal(env.pending().items.length, 1); // partly prepared stays
  env.queue.prepareItems(order.id, { operationId: env.id(), all: true, throughOrderItemId: order.items.at(-1)!.id });
  assert.deepEqual([env.pending().items, env.done().items.map((item) => item.orderId), env.done().counts], [[], [order.id], { pending: 0, prepared: 1 }]);
  assert.ok(preparationQueueSchema.safeParse(env.done()).success);
  env.set('09:00', '2026-12-06');
  assert.deepEqual(env.done().items, []); // another day
});

test('R16 payment and preparation are independent', () => {
  const env = setup();
  const order = env.place(1, [env.line('Cà phê sữa', 2)]);
  const stored = env.room.orders.find((item) => item.id === order.id)!;
  Object.assign(stored, { status: 'PAID', paidAmount: stored.itemsAmount }); // BL-060
  assert.equal(env.queue.getPreparationOrder(order.id).items[0].preparedQuantity, 0); // paying prepares nothing
  assert.deepEqual(env.pending().items.map((item) => [item.orderId, item.status]), [[order.id, 'PAID']]);
  env.queue.prepareItems(order.id, { operationId: env.id(), all: true, throughOrderItemId: order.items.at(-1)!.id });
  assert.deepEqual([stored.status, stored.paidAmount], ['PAID', 70_000]); // preparing never changes payment
  const open = env.place(2, [env.line('Trà đào')]);
  env.queue.prepareItems(open.id, { operationId: env.id(), all: true, throughOrderItemId: open.items.at(-1)!.id });
  assert.deepEqual([env.orders.getOrder(open.id).status, env.orders.getOrder(open.id).amounts.paid], ['OPEN', 0]);
});

test('R17 the deadline is the oldest pending send time plus 15 minutes and moves when that line is done', () => {
  const env = setup('10:00');
  const order = env.place(1, [env.line('Cà phê sữa')]);
  env.set('10:05');
  env.orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [env.line('Trà đào')], requestId: env.id() });
  const card = () => env.pending().items[0];
  assert.deepEqual([card().oldestPendingAt, card().deadlineAt], [at('10:00'), at('10:15')]);
  assert.equal(env.queue.getPreparationOrder(order.id).waitThresholdMinutes, 15);
  env.queue.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: order.items[0].id, quantity: 1 }] });
  assert.deepEqual([card().oldestPendingAt, card().deadlineAt], [at('10:05'), at('10:20')]);
  const refreshed = env.queue.getPreparationOrder(order.id);
  env.queue.prepareItems(order.id, { operationId: env.id(), all: true, throughOrderItemId: refreshed.items.at(-1)!.id });
  const finished = env.queue.getPreparationOrder(order.id);
  assert.deepEqual([finished.oldestPendingAt, finished.deadlineAt], [null, null]);
});

test('R18 the queue is oldest first; search ignores diacritics and matches code or location; the filter keeps one service type', () => {
  const env = setup('10:00');
  const late = env.place(5, [env.line('Cà phê sữa')]);
  env.set('10:01');
  const takeaway = env.orders.placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [env.line('Trà đào')], requestId: env.id() }).order;
  env.set('10:02');
  const b12 = env.place(12, [env.line('Bạc xỉu')]);
  assert.deepEqual(env.pending().items.map((item) => item.orderId), [late.id, takeaway.id, b12.id]);
  assert.deepEqual(env.pending('b12').items.map((item) => item.orderId), [b12.id]);
  assert.deepEqual(env.pending(takeaway.code.toLowerCase()).items.map((item) => item.orderId), [takeaway.id]);
  assert.deepEqual(env.pending('', 'TAKEAWAY').items.map((item) => [item.orderId, item.location]), [[takeaway.id, null]]);
  assert.deepEqual(env.pending('', 'DINE_IN').counts, { pending: 2, prepared: 0 });
});

test('room orders show the current room after a transfer; D11 the queue works without an open shift', () => {
  const env = setup('10:00', { shiftOpen: false });
  assert.deepEqual(env.pending().items, []);
  const rental = {
    id: 1, roomId: 2, bookingId: null, contactName: 'Nguyễn Lan', phone: '092 222 3333', guestCount: 2, checkedInAt: at('09:00'),
    expectedCheckoutAt: at('12:00'), checkedOutAt: null, snapshot: { hourlyRate: 60_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 },
    endReason: null, billing: null, movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null,
  };
  env.room.rentals.push(rental);
  env.pos.shift.open({ topUp: 0 });
  const order = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Trà đào')], requestId: env.id() }).order;
  env.pos.shift.close({ countedCash: 0, explanation: null });
  assert.equal(env.pending().items[0].location, 'P02 · Phòng Lá');
  env.room.rentals.push({ ...rental, id: 2, roomId: 5, movedFromRentalId: 1, orderId: order.id });
  rental.movedToRentalId = 2 as never;
  assert.equal(env.pending().items[0].location, 'P05 · Phòng Trúc');
  assert.equal(env.queue.prepareItems(order.id, { operationId: env.id(), all: true, throughOrderItemId: order.items.at(-1)!.id }).order.pendingUnits, 0);
});

test('a line\'s status is PENDING, PREPARED or CANCELLED, never a delivery state', () => {
  const env = setup();
  const order = env.place(1, [env.line('Cà phê sữa', 2), env.line('Trà đào', 1), env.line('Bạc xỉu', 1)]);
  const [a, b, c] = order.items.map((item) => env.pos.lines.find((line) => line.id === item.id)!);
  a.preparedQuantity = 1;
  b.preparedQuantity = 1;
  c.cancelledQuantity = 1;
  assert.deepEqual(env.queue.getPreparationOrder(order.id).items.map((item) => item.status), ['PENDING', 'PREPARED', 'CANCELLED']);
});
