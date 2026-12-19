import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { createFixtureState } = await import('../src/features/room-bookings/api/room-fixture-state.ts');
const { createRoomRentalStore } = await import('../src/features/room-bookings/api/room-rental-store.ts');
const { fixtureRooms } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { createPosFixtureState } = await import('../src/features/orders/api/pos-fixture-state.ts');
const { createOrderStore } = await import('../src/features/orders/api/order-store.ts');

// BL-058 changes to the BL-057 rental store: the room charge goes to an open order (D14), and
// readiness looks at every order of the guest's stay (R20).

type Seed = Parameters<typeof createFixtureState>[0]['seed'];
type FixtureRental = Seed['rentals'][number];
type FixtureOrder = NonNullable<Seed['orders']>[number];

const today = '2026-12-05';
const at = (time: string) => toInstant(today, parseTime(time));
const snapshot = { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 };

const rentalSeed = (overrides: Partial<FixtureRental> = {}): FixtureRental => ({
  id: 1, roomId: 1, bookingId: null, contactName: 'Trần Quốc Bảo', phone: '091 555 6666', guestCount: 2,
  checkedInAt: at('08:00'), expectedCheckoutAt: at('12:00'), checkedOutAt: null, snapshot, endReason: null, billing: null,
  movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null, ...overrides,
});

/** A room order the POS created for rental 1 and that BL-060 already collected. */
const paidRoomOrder = (overrides: Partial<FixtureOrder> = {}): FixtureOrder => ({
  id: 1, rentalIds: [], status: 'PAID', itemsAmount: 50_000, pendingItems: 0, paidAmount: 50_000,
  serviceType: 'STUDY_ROOM', tableId: null, serviceRentalId: 1, createdAt: at('08:30'), shiftId: 1, ...overrides,
});

function setup(time: string, seed: Partial<Seed>) {
  const clock = { value: new Date(at(time)) };
  const state = createFixtureState({ now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [], orders: [], ...seed } });
  const set = (value: string) => { clock.value = new Date(at(value)); };
  return { state, rentals: createRoomRentalStore(state), set };
}

test('D14 checkout records the room charge on a new open order when the linked order is paid', () => {
  const { state, rentals } = setup('10:00', { rentals: [rentalSeed({ orderId: 1 })], orders: [paidRoomOrder()] });
  const before = JSON.stringify(state.orders[0]);
  const out = rentals.checkOut(1);
  assert.equal(JSON.stringify(state.orders[0]), before); // the paid order is untouched
  assert.notEqual(out.order?.id, 1);
  assert.deepEqual([out.order?.status, out.order?.roomCharge, out.order?.itemsAmount, out.order?.paidAmount], ['OPEN', 160_000, 0, 0]);
  assert.deepEqual(state.orders.find((order) => order.id === out.order!.id)!.rentalIds, [1]);
  assert.deepEqual(out.readyBlockers, ['ORDER_UNPAID']);
  assert.equal(rentals.checkOut(1).order?.id, out.order?.id); // a retry keeps the same order
});

test('D14 a transfer after payment moves the guest onto a new open order and leaves the paid order alone', () => {
  const { state, rentals, set } = setup('09:00', { rentals: [rentalSeed({ orderId: 1 })], orders: [paidRoomOrder()] });
  const before = JSON.stringify(state.orders[0]);
  const { from, to } = rentals.moveRental(1, { roomId: 6 });
  assert.equal(JSON.stringify(state.orders[0]), before);
  assert.deepEqual([from.order?.id, to.order?.id, to.order?.status], [to.order?.id, from.order?.id, 'OPEN']);
  assert.notEqual(to.order?.id, 1);
  set('10:00');
  const out = rentals.checkOut(to.id);
  assert.deepEqual(state.orders.find((order) => order.id === out.order!.id)!.rentalIds, [1, to.id]);
  assert.equal(out.order?.roomCharge, 80_000 + 80_000); // 08:00–09:00, then the 60-minute minimum
});

test('D14 a cancelled linked order is skipped too', () => {
  const { state, rentals } = setup('10:00', { rentals: [rentalSeed({ orderId: 1 })], orders: [paidRoomOrder({ status: 'CANCELLED', paidAmount: 0 })] });
  const out = rentals.checkOut(1);
  assert.notEqual(out.order?.id, 1);
  assert.deepEqual(state.orders[0].rentalIds, []);
});

test('R20 readiness checks every order of the stay: unpaid and pending items on any of them block it', () => {
  const posOrder = paidRoomOrder({ id: 2, status: 'OPEN', paidAmount: 0, itemsAmount: 50_000, pendingItems: 2 });
  const { state, rentals } = setup('10:00', {
    rentals: [rentalSeed({ checkedOutAt: at('09:00'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 }, orderId: 1 })],
    orders: [{ id: 1, rentalIds: [1], status: 'PAID', itemsAmount: 0, pendingItems: 0, paidAmount: 80_000 }, posOrder],
  });
  assert.deepEqual(rentals.getRental(1).readyBlockers, ['ORDER_UNPAID', 'ITEMS_PENDING']);
  const second = state.orders[1];
  Object.assign(second, { status: 'PAID', paidAmount: 50_000 });
  assert.deepEqual(rentals.getRental(1).readyBlockers, ['ITEMS_PENDING']); // R16: payment does not finish preparation
  second.pendingItems = 0;
  assert.deepEqual(rentals.getRental(1).readyBlockers, []);
  assert.equal(rentals.confirmReady(1).status, 'COMPLETED');
});

test('R20 an order created for a rental the guest moved from still counts for the rental they checked out of', () => {
  const { state, rentals, set } = setup('09:00', {
    rentals: [rentalSeed({ orderId: 1 })],
    orders: [paidRoomOrder({ status: 'OPEN', paidAmount: 0, pendingItems: 1 })],
  });
  const { to } = rentals.moveRental(1, { roomId: 6 });
  set('10:00');
  rentals.checkOut(to.id);
  const order = state.orders.find((item) => item.id === 1)!;
  assert.deepEqual(order.rentalIds, [1, to.id]); // the open order carries both charges (CL-30)
  Object.assign(order, { status: 'PAID', paidAmount: 50_000 + 160_000 });
  assert.deepEqual(rentals.getRental(to.id).readyBlockers, ['ITEMS_PENDING']);
});

test('BH10 "Tiền món" and readiness follow the lines placed through the order store', () => {
  const { state, rentals, set } = setup('09:00', { rentals: [rentalSeed()] });
  const pos = createPosFixtureState(state);
  const orders = createOrderStore(pos);
  const itemId = pos.menuItems.find((item) => item.name === 'Cà phê sữa')!.id;
  const { order } = orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [{ menuItemId: itemId, quantity: 2, notes: null }], requestId: 'r1' });
  assert.deepEqual([rentals.getRental(1).order?.id, rentals.getRental(1).order?.itemsAmount], [order.id, 70_000]);
  set('10:00');
  const out = rentals.checkOut(1);
  assert.deepEqual([out.order?.id, out.order?.roomCharge, out.order?.total], [order.id, 160_000, 230_000]);
  assert.deepEqual(out.readyBlockers, ['ORDER_UNPAID', 'ITEMS_PENDING']);
  assert.deepEqual(orders.getOrder(order.id).amounts, { items: 70_000, surcharges: 0, roomCharge: 160_000, total: 230_000, paid: 0, due: 230_000, refunded: 0 });
});

test('D14 the checkout preview matches the order checkout will use: a paid order adds nothing', () => {
  const { rentals } = setup('10:00', { rentals: [rentalSeed({ orderId: 1 })], orders: [paidRoomOrder()] });
  const preview = rentals.checkoutPreview(1);
  assert.deepEqual([preview.roomCharge, preview.itemsAmount, preview.total], [160_000, 0, 160_000]);
  const out = rentals.checkOut(1);
  assert.deepEqual([out.order?.roomCharge, out.order?.itemsAmount, out.order?.total], [preview.roomCharge, preview.itemsAmount, preview.total]);
});

test('D14 the checkout preview of an open order includes its items and earlier room charges, as checkout does', () => {
  const { rentals, set } = setup('09:00', { rentals: [rentalSeed({ orderId: 1 })], orders: [paidRoomOrder({ status: 'OPEN', paidAmount: 0 })] });
  const { to } = rentals.moveRental(1, { roomId: 6 });
  set('10:00');
  const preview = rentals.checkoutPreview(to.id);
  assert.deepEqual([preview.roomCharge, preview.itemsAmount, preview.total], [160_000, 50_000, 210_000]);
  const out = rentals.checkOut(to.id);
  assert.deepEqual([out.order?.roomCharge, out.order?.itemsAmount, out.order?.total], [preview.roomCharge, preview.itemsAmount, preview.total]);
});
