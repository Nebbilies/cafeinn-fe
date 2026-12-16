import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { createFixtureState } = await import('../src/features/room-bookings/api/room-fixture-state.ts');
const { createRoomRentalStore } = await import('../src/features/room-bookings/api/room-rental-store.ts');
const { fixtureRooms } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { createPosFixtureState } = await import('../src/features/orders/api/pos-fixture-state.ts');
const { createOrderStore } = await import('../src/features/orders/api/order-store.ts');
const { OrderError } = await import('../src/features/orders/api/order-error.ts');
const { orderSchema, placeOrderResultSchema, serviceContextsSchema } = await import('../src/features/orders/schemas/order.schema.ts');

type Seed = Parameters<typeof createFixtureState>[0]['seed'];
type FixtureRental = Seed['rentals'][number];

const today = '2026-12-05';
const at = (time: string) => toInstant(today, parseTime(time));
const snapshot = { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 };

const rentalSeed = (overrides: Partial<FixtureRental> = {}): FixtureRental => ({
  id: 1, roomId: 1, bookingId: null, contactName: 'Trần Quốc Bảo', phone: '091 555 6666', guestCount: 2,
  checkedInAt: at('08:00'), expectedCheckoutAt: at('12:00'), checkedOutAt: null, snapshot, endReason: null, billing: null,
  movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null, ...overrides,
});

function setup(time = '10:00', { seed = {}, shiftOpen = true }: { seed?: Partial<Seed>; shiftOpen?: boolean } = {}) {
  const clock = { value: new Date(at(time)) };
  const room = createFixtureState({ now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [], orders: [], ...seed } });
  const pos = createPosFixtureState(room, { shiftOpen });
  const orders = createOrderStore(pos);
  const rentals = createRoomRentalStore(room);
  const set = (value: string) => { clock.value = new Date(at(value)); };
  const itemId = (name: string) => pos.menuItems.find((item) => item.name === name)!.id;
  const line = (name: string, quantity = 1, notes: string | null = null) => ({ menuItemId: itemId(name), quantity, notes });
  let request = 0;
  const id = () => `request-${++request}`;
  return { room, pos, orders, rentals, set, itemId, line, id };
}

const dump = (env: ReturnType<typeof setup>) => JSON.stringify([env.room.orders, env.room.rentals, env.pos.lines, env.pos.tables, env.pos.audit]);

function rejects(action: () => unknown, code: string, details: Record<string, unknown> = {}) {
  assert.throws(action, (error: unknown) => {
    if (!(error instanceof OrderError) || error.code !== code) return false;
    for (const [key, value] of Object.entries(details)) assert.equal((error as unknown as Record<string, unknown>)[key], value);
    return true;
  });
}

test('R3 no duplicate open order: two confirmations for one table share the order; another table gets its own', () => {
  const env = setup();
  const { orders, line, id } = env;
  const first = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [line('Cà phê sữa')], requestId: id() });
  const second = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [line('Trà đào', 2)], requestId: id() });
  assert.deepEqual([first.created, second.created, second.order.id], [true, false, first.order.id]);
  assert.equal(second.order.items.length, 2);
  const other = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 2 }, lines: [line('Cà phê đen')], requestId: id() });
  assert.notEqual(other.order.id, first.order.id);
  assert.equal(env.room.orders.filter((order) => order.tableId === 1 && order.status === 'OPEN').length, 1);
  assert.ok(placeOrderResultSchema.safeParse(second).success);
  assert.deepEqual(env.pos.audit.map((entry) => entry.action), ['ORDER_CREATED', 'ORDER_ITEMS_CHANGED', 'ORDER_ITEMS_CHANGED', 'ORDER_CREATED', 'ORDER_ITEMS_CHANGED']);
});

test('R21 the first table order marks the table occupied; the table picker shows the open order', () => {
  const { orders, line, id } = setup();
  const { order } = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 3 }, lines: [line('Bạc xỉu')], requestId: id() });
  const contexts = orders.getServiceContexts();
  assert.ok(serviceContextsSchema.safeParse(contexts).success);
  const b03 = contexts.tables.find((table) => table.code === 'B03')!;
  assert.deepEqual([b03.occupancy, b03.openOrder], ['OCCUPIED', { id: order.id, code: order.code }]);
  assert.equal(contexts.tables.find((table) => table.code === 'B36')!.status, 'INACTIVE');
});

test('R1 takeaway creates a new order on every confirmation from the context', () => {
  const { orders, line, id } = setup();
  const a = orders.placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [line('Cà phê đen')], requestId: id() });
  const b = orders.placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [line('Cà phê đen')], requestId: id() });
  assert.deepEqual([a.created, b.created, a.order.id === b.order.id], [true, true, false]);
  assert.deepEqual([a.order.serviceType, a.order.table, a.order.rental], ['TAKEAWAY', null, null]);
  assert.equal(orders.getOpenOrder({ serviceType: 'TAKEAWAY' }), null);
});

test('R19 a room order links the in-use rental; a transfer keeps the same order for the new rental', () => {
  const env = setup('10:00', { seed: { rentals: [rentalSeed()] } });
  const { orders, rentals, line, id, set } = env;
  const { order, created } = orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [line('Trà sữa ô long', 2)], requestId: id() });
  assert.equal(created, true);
  assert.deepEqual([order.rental?.room.code, rentals.getRental(1).order?.id, rentals.getRental(1).order?.itemsAmount], ['P01', order.id, 88_000]);
  set('10:20');
  const { to } = rentals.moveRental(1, { roomId: 6 });
  const again = orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: to.id }, lines: [line('Cà phê sữa')], requestId: id() });
  assert.deepEqual([again.created, again.order.id, again.order.rental?.id, again.order.rental?.room.code], [false, order.id, to.id, 'P06']);
  assert.equal(orders.getServiceContexts().rentals.find((rental) => rental.id === to.id)?.openOrder?.id, order.id);
});

test('R5 price snapshot: a later price change keeps old lines and snapshots the new line; amounts follow R9', () => {
  const { orders, pos, line, id, itemId } = setup();
  const context = { serviceType: 'DINE_IN', tableId: 1 } as const;
  orders.placeOrder({ context, lines: [line('Cà phê sữa', 2)], requestId: id() });
  pos.menuItems.find((item) => item.id === itemId('Cà phê sữa'))!.unitPrice = 40_000;
  const { order } = orders.placeOrder({ context, lines: [line('Cà phê sữa', 1)], requestId: id() });
  assert.deepEqual(order.items.map((item) => [item.unitPrice, item.amount]), [[35_000, 70_000], [40_000, 40_000]]);
  assert.deepEqual(order.amounts, { items: 110_000, surcharges: 0, roomCharge: 0, total: 110_000, paid: 0, due: 110_000 });
  assert.notEqual(order.items[0].id, order.items[1].id); // R6: never merged into the earlier line
});

test('R7 add-on after payment: the paid order is untouched; confirming through the context creates a new order', () => {
  const env = setup();
  const { orders, line, id } = env;
  const context = { serviceType: 'DINE_IN', tableId: 5 } as const;
  const { order } = orders.placeOrder({ context, lines: [line('Cà phê sữa')], requestId: id() });
  const stored = env.room.orders.find((item) => item.id === order.id)!;
  Object.assign(stored, { status: 'PAID', paidAmount: stored.itemsAmount }); // BL-060 payment
  const before = JSON.stringify([stored, env.pos.linesOf(order.id)]);
  rejects(() => orders.addOrderItems(order.id, { lines: [line('Trà đào')], requestId: id() }), 'ORDER_ALREADY_PAID');
  rejects(() => orders.changeOrderItem(order.id, order.items[0].id, { quantity: 0, requestId: id() }), 'ORDER_CHANGE_NOT_ALLOWED');
  assert.equal(JSON.stringify([stored, env.pos.linesOf(order.id)]), before);
  assert.deepEqual(orders.getOrder(order.id).allowedActions, []);
  assert.equal(orders.getOpenOrder(context), null);
  const next = orders.placeOrder({ context, lines: [line('Trà đào')], requestId: id() });
  assert.deepEqual([next.created, next.order.id !== order.id, next.order.status], [true, true, 'OPEN']);
});

test('R2 without an open shift, place, add and change are rejected and nothing is written', () => {
  const open = setup();
  const placed = open.orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [open.line('Cà phê sữa', 2)], requestId: open.id() });
  open.pos.shift.close({ countedCash: 0, explanation: null });
  const before = dump(open);
  rejects(() => open.orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 2 }, lines: [open.line('Cà phê sữa')], requestId: open.id() }), 'SHIFT_NOT_OPEN');
  rejects(() => open.orders.addOrderItems(placed.order.id, { lines: [open.line('Trà đào')], requestId: open.id() }), 'SHIFT_NOT_OPEN');
  rejects(() => open.orders.changeOrderItem(placed.order.id, placed.order.items[0].id, { quantity: 1, requestId: open.id() }), 'SHIFT_NOT_OPEN');
  assert.equal(dump(open), before);
  const closed = setup('10:00', { shiftOpen: false });
  assert.deepEqual(closed.orders.getCurrentShift(), { shift: null });
  assert.equal(open.orders.getCurrentShift().shift, null);
});

test('R4 unavailable or unknown items reject the whole confirmation; invalid quantities and notes too', () => {
  const env = setup();
  const { orders, line, id, itemId } = env;
  const context = { serviceType: 'DINE_IN', tableId: 1 } as const;
  const before = dump(env);
  for (const name of ['Matcha latte', 'Cold brew']) {
    rejects(() => orders.placeOrder({ context, lines: [line('Cà phê sữa'), line(name)], requestId: id() }), 'MENU_ITEM_UNAVAILABLE', { menuItemId: itemId(name) });
  }
  rejects(() => orders.placeOrder({ context, lines: [{ menuItemId: 999, quantity: 1, notes: null }], requestId: id() }), 'MENU_ITEM_UNAVAILABLE', { menuItemId: 999 });
  for (const quantity of [0, -1, 1.5, 100]) rejects(() => orders.placeOrder({ context, lines: [line('Cà phê sữa', quantity)], requestId: id() }), 'VALIDATION_ERROR');
  rejects(() => orders.placeOrder({ context, lines: [line('Cà phê sữa', 1, 'x'.repeat(256))], requestId: id() }), 'VALIDATION_ERROR');
  rejects(() => orders.placeOrder({ context, lines: [], requestId: id() }), 'VALIDATION_ERROR');
  rejects(() => orders.placeOrder({ context, lines: [line('Cà phê sữa')], requestId: '' }), 'VALIDATION_ERROR');
  assert.equal(dump(env), before);
});

test('R1/R2 an inactive table or a rental not in use is rejected', () => {
  const env = setup('10:00', { seed: { rentals: [rentalSeed({ checkedOutAt: at('09:00'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 } })] } });
  const { orders, line, id } = env;
  rejects(() => orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 36 }, lines: [line('Cà phê sữa')], requestId: id() }), 'TABLE_UNAVAILABLE');
  rejects(() => orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 99 }, lines: [line('Cà phê sữa')], requestId: id() }), 'TABLE_UNAVAILABLE');
  rejects(() => orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [line('Cà phê sữa')], requestId: id() }), 'RENTAL_NOT_IN_USE');
  rejects(() => orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 99 }, lines: [line('Cà phê sữa')], requestId: id() }), 'RENTAL_NOT_IN_USE');
  assert.deepEqual(orders.getServiceContexts().rentals, []);
  rejects(() => orders.getOrder(999), 'ORDER_NOT_FOUND');
});

test('R8a reducing a sent line keeps the cancelled count and never goes below prepared + cancelled', () => {
  const env = setup();
  const { orders, pos, line, id } = env;
  const { order } = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [line('Cà phê sữa', 5), line('Trà đào', 2)], requestId: id() });
  const [coffee, tea] = order.items;
  Object.assign(pos.lines.find((item) => item.id === coffee.id)!, { preparedQuantity: 1, cancelledQuantity: 1 });
  const reduced = orders.changeOrderItem(order.id, coffee.id, { quantity: 3, requestId: id() });
  const after = reduced.items.find((item) => item.id === coffee.id)!;
  assert.deepEqual([after.quantity, after.preparedQuantity, after.cancelledQuantity, after.remainingQuantity, after.minQuantity], [3, 1, 1, 1, 2]);
  rejects(() => orders.changeOrderItem(order.id, coffee.id, { quantity: 1, requestId: id() }), 'ORDER_CHANGE_NOT_ALLOWED', { minQuantity: 2 });
  rejects(() => orders.changeOrderItem(order.id, coffee.id, { quantity: 4, requestId: id() }), 'ORDER_CHANGE_NOT_ALLOWED'); // an increase is a new line
  rejects(() => orders.changeOrderItem(order.id, coffee.id, { quantity: 3, requestId: id() }), 'ORDER_CHANGE_NOT_ALLOWED');
  rejects(() => orders.changeOrderItem(order.id, 999, { quantity: 0, requestId: id() }), 'ORDER_ITEM_NOT_FOUND');
  rejects(() => orders.changeOrderItem(order.id, coffee.id, { quantity: -1, requestId: id() }), 'VALIDATION_ERROR');
  // "Remove" on a partly prepared line keeps only the prepared and cancelled units.
  const removed = orders.changeOrderItem(order.id, coffee.id, { quantity: 2, requestId: id() });
  assert.deepEqual(removed.items.find((item) => item.id === coffee.id)!.status, 'PREPARED');
  // 0 deletes an untouched line; the order stays open with its other lines (CL-24).
  const deleted = orders.changeOrderItem(order.id, tea.id, { quantity: 0, requestId: id() });
  assert.deepEqual([deleted.items.map((item) => item.id), deleted.status], [[coffee.id], 'OPEN']);
  assert.deepEqual(env.pos.audit.at(-1)?.payload, { changes: [{ orderItemId: tea.id, before: 2, after: 0 }] });
});

test('R8a a line removed to nothing leaves an open order with no lines', () => {
  const { orders, line, id } = setup();
  const { order } = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [line('Cà phê sữa')], requestId: id() });
  const empty = orders.changeOrderItem(order.id, order.items[0].id, { quantity: 0, requestId: id() });
  assert.deepEqual([empty.items, empty.status, empty.amounts.total], [[], 'OPEN', 0]);
  assert.ok(orderSchema.safeParse(empty).success);
});

test('G5 a repeated request id returns the stored result without a second change', () => {
  const env = setup();
  const { orders, line } = env;
  const first = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [line('Cà phê sữa')], requestId: 'same-place' });
  const again = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [line('Cà phê sữa')], requestId: 'same-place' });
  assert.deepEqual([again.created, again.order.items.length], [true, 1]);
  assert.deepEqual(again, first);
  const takeaway = orders.placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [line('Cà phê đen')], requestId: 'same-takeaway' });
  assert.equal(orders.placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [line('Cà phê đen')], requestId: 'same-takeaway' }).order.id, takeaway.order.id);
  orders.addOrderItems(first.order.id, { lines: [line('Trà đào', 2)], requestId: 'same-add' });
  assert.equal(orders.addOrderItems(first.order.id, { lines: [line('Trà đào', 2)], requestId: 'same-add' }).items.length, 2);
  const [coffee, tea] = orders.getOrder(first.order.id).items;
  orders.changeOrderItem(first.order.id, tea.id, { quantity: 1, requestId: 'same-change' });
  const repeated = orders.changeOrderItem(first.order.id, tea.id, { quantity: 1, requestId: 'same-change' });
  assert.deepEqual(repeated.items.map((item) => item.quantity), [coffee.quantity, 1]);
  assert.equal(env.room.orders.length, 2);
});

test('G5 a replay returns the stored response, not the order as it is now', () => {
  const { orders, line } = setup();
  const context = { serviceType: 'DINE_IN', tableId: 1 } as const;
  const a = orders.placeOrder({ context, lines: [line('Cà phê sữa', 3)], requestId: 'place-a' });
  orders.placeOrder({ context, lines: [line('Trà đào')], requestId: 'place-b' });
  assert.deepEqual(orders.placeOrder({ context, lines: [line('Cà phê sữa', 3)], requestId: 'place-a' }), a);
  const coffee = a.order.items[0];
  const changeA = orders.changeOrderItem(a.order.id, coffee.id, { quantity: 2, requestId: 'change-a' });
  orders.changeOrderItem(a.order.id, coffee.id, { quantity: 1, requestId: 'change-b' });
  const replayA = orders.changeOrderItem(a.order.id, coffee.id, { quantity: 2, requestId: 'change-a' });
  assert.deepEqual(replayA, changeA);
  assert.equal(replayA.items[0].quantity, 2);
  assert.equal(orders.getOrder(a.order.id).items[0].quantity, 1); // the replay changed nothing
  const addA = orders.addOrderItems(a.order.id, { lines: [line('Bạc xỉu')], requestId: 'add-a' });
  orders.addOrderItems(a.order.id, { lines: [line('Cà phê đen')], requestId: 'add-b' });
  assert.deepEqual(orders.addOrderItems(a.order.id, { lines: [line('Bạc xỉu')], requestId: 'add-a' }), addA);
  replayA.items[0].quantity = 99; // a caller cannot change the stored response
  assert.equal(orders.changeOrderItem(a.order.id, coffee.id, { quantity: 2, requestId: 'change-a' }).items[0].quantity, 2);
});

test('the order summary that BL-057 reads follows every line change', () => {
  const env = setup();
  const { orders, pos, line, id } = env;
  const { order } = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 1 }, lines: [line('Cà phê sữa', 2), line('Trà đào')], requestId: id() });
  const stored = () => env.room.orders.find((item) => item.id === order.id)!;
  assert.deepEqual([stored().itemsAmount, stored().pendingItems], [115_000, 3]);
  pos.lines.find((item) => item.id === order.items[0].id)!.preparedQuantity = 1;
  orders.changeOrderItem(order.id, order.items[1].id, { quantity: 0, requestId: id() });
  assert.deepEqual([stored().itemsAmount, stored().pendingItems], [70_000, 1]);
});

test('the menu lists every item with its status; notes are trimmed and an empty note is null', () => {
  const { orders, line, id } = setup();
  const menu = orders.getMenu();
  assert.equal(menu.categories[0].name, 'Cà phê');
  assert.ok(menu.items.some((item) => item.status === 'OUT_OF_STOCK'));
  assert.ok(menu.items.some((item) => item.status === 'DISCONTINUED'));
  const { order } = orders.placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [line('Cà phê sữa', 1, '  Ít đá  '), line('Trà đào', 1, '   ')], requestId: id() });
  assert.deepEqual(order.items.map((item) => item.notes), ['Ít đá', null]);
});
