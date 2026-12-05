import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { createFixtureState } = await import('../src/features/room-bookings/api/room-fixture-state.ts');
const { createRoomBookingStore, RoomBookingError } = await import('../src/features/room-bookings/api/room-booking-store.ts');
const { createRoomRentalStore } = await import('../src/features/room-bookings/api/room-rental-store.ts');
const { fixtureRooms } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { roomRentalSchema } = await import('../src/features/room-bookings/schemas/room-rental.schema.ts');
const { roomBookingSchema, roomAvailabilitySchema } = await import('../src/features/room-bookings/schemas/room-booking.schema.ts');

type Seed = Parameters<typeof createFixtureState>[0]['seed'];
type FixtureBooking = Seed['bookings'][number];
type FixtureRental = Seed['rentals'][number];

const today = '2026-12-05';
const at = (time: string, date = today) => toInstant(date, parseTime(time));
const snapshot = { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 };

function setup(time: string, seed: Partial<Seed> = {}) {
  const clock = { value: new Date(at(time)) };
  const state = createFixtureState({
    now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [], orders: [], ...seed },
  });
  const bookings = createRoomBookingStore(state);
  const rentals = createRoomRentalStore(state);
  const set = (value: string) => { clock.value = new Date(at(value)); };
  return { bookings, rentals, clock, set };
}

const heldBooking = (overrides: Partial<FixtureBooking> = {}): FixtureBooking => ({
  id: 1, roomId: 1, contactName: 'Nguyễn Minh Anh', phone: '090 123 4567', email: null, channel: 'STAFF_ASSISTED',
  guestCount: 4, start: at('14:00'), end: at('16:00'), status: 'HELD', ...overrides,
});

const rentalSeed = (overrides: Partial<FixtureRental> = {}): FixtureRental => ({
  id: 1, roomId: 1, bookingId: null, contactName: 'Trần Quốc Bảo', phone: '091 555 6666', guestCount: 2,
  checkedInAt: at('08:00'), expectedCheckoutAt: at('12:00'), checkedOutAt: null, snapshot, endReason: null, billing: null,
  movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null, ...overrides,
});

/** A rental checked out at 09:00 with an unpaid order. */
const checkedOutSeed = (overrides: Partial<FixtureRental> = {}) => ({
  rentals: [rentalSeed({ checkedOutAt: at('09:00'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 }, orderId: 1, ...overrides })],
  orders: [{ id: 1, rentalIds: [overrides.id ?? 1], status: 'OPEN' as const, itemsAmount: 0, pendingItems: 0, paidAmount: 0 }],
});

const walkIn = { roomId: 8, contactName: 'Khách lẻ Hùng', phone: '0912345678', guestCount: 2 };

function rejects(action: () => unknown, code: string) {
  assert.throws(action, (error: unknown) => error instanceof RoomBookingError && error.code === code);
}

const blocksOf = (store: ReturnType<typeof setup>['bookings'], roomId: number) => store.getSchedule(today, 1).rooms.find((room) => room.id === roomId)!.blocks;

test('check-in snapshots the room, starts billing now and marks the booking checked in', () => {
  const { bookings, rentals } = setup('13:45', { bookings: [heldBooking()] });
  const before = bookings.getBooking(1);
  assert.deepEqual([before.allowedActions, before.checkInBlocker, before.rental], [['CHECK_IN', 'CANCEL'], null, null]);
  const rental = rentals.checkIn(1, { guestCount: 5 });
  assert.doesNotThrow(() => roomRentalSchema.parse(rental));
  assert.equal(rental.status, 'IN_USE');
  assert.equal(rental.checkInType, 'BOOKED');
  assert.deepEqual(rental.booking, { id: 1, code: 'DP001' });
  assert.deepEqual(rental.room, { id: 1, code: 'P01', name: 'Phòng Mộc' });
  assert.deepEqual([rental.contactName, rental.phone, rental.guestCount], ['Nguyễn Minh Anh', '090 123 4567', 5]);
  assert.deepEqual([rental.checkedInAt, rental.expectedCheckoutAt, rental.checkedOutAt], [at('13:45'), at('16:00'), null]);
  assert.deepEqual(rental.snapshot, snapshot);
  assert.equal(rental.estimatedAmount, 180_000); // 13:45 → 16:00 = 135 minutes
  assert.deepEqual([rental.billing, rental.order, rental.readyBlockers, rental.overstay], [null, null, [], false]);
  assert.ok(rental.allowedActions.includes('CHECK_OUT'));
  const after = bookings.getBooking(1);
  assert.doesNotThrow(() => roomBookingSchema.parse(after));
  assert.deepEqual([after.status, after.allowedActions, after.checkInBlocker, after.rental], ['CHECKED_IN', [], null, { id: rental.id, status: 'IN_USE' }]);
  assert.deepEqual(rentals.getRental(rental.id), rental);
  rejects(() => rentals.checkIn(1, { guestCount: 5 }), 'CHECK_IN_NOT_ALLOWED');
  rejects(() => rentals.getRental(99), 'RENTAL_NOT_FOUND');
  rejects(() => rentals.checkIn(99, { guestCount: 1 }), 'BOOKING_NOT_FOUND');
});

test('check-in accepts more guests than booked up to the room capacity', () => {
  const { rentals } = setup('14:00', { bookings: [heldBooking()] });
  rejects(() => rentals.checkIn(1, { guestCount: 0 }), 'VALIDATION_ERROR');
  rejects(() => rentals.checkIn(1, { guestCount: 1.5 }), 'VALIDATION_ERROR');
  rejects(() => rentals.checkIn(1, { guestCount: 7 }), 'CAPACITY_EXCEEDED'); // P01 holds 6
  assert.equal(rentals.checkIn(1, { guestCount: 6 }).guestCount, 6);
});

test('the check-in window runs from 15 minutes early until the hold expires', () => {
  const { bookings, rentals, set } = setup('13:44', { bookings: [heldBooking()] });
  assert.equal(bookings.getBooking(1).checkInBlocker, 'TOO_EARLY');
  assert.ok(!bookings.getBooking(1).allowedActions.includes('CHECK_IN'));
  rejects(() => rentals.checkIn(1, { guestCount: 4 }), 'CHECK_IN_NOT_ALLOWED');
  set('13:45');
  assert.deepEqual([bookings.getBooking(1).allowedActions, bookings.getBooking(1).checkInBlocker], [['CHECK_IN', 'CANCEL'], null]);
  set('14:44');
  assert.deepEqual(bookings.getBooking(1).allowedActions, ['CHECK_IN', 'CANCEL', 'MARK_NO_SHOW']);
  set('14:45');
  assert.deepEqual([bookings.getBooking(1).status, bookings.getBooking(1).allowedActions, bookings.getBooking(1).checkInBlocker], ['NO_SHOW', [], null]);
  rejects(() => rentals.checkIn(1, { guestCount: 4 }), 'CHECK_IN_NOT_ALLOWED');
});

test('a booking far ahead is too early, whatever the room state now', () => {
  const { bookings } = setup('10:10', { bookings: [heldBooking({ start: at('14:00', '2026-12-06'), end: at('16:00', '2026-12-06') })], rentals: [rentalSeed()] });
  assert.equal(bookings.getBooking(1).checkInBlocker, 'TOO_EARLY');
});

test('a held booking cannot be checked in while its room is occupied, not ready, in maintenance or held', () => {
  const occupied = setup('13:50', { bookings: [heldBooking()], rentals: [rentalSeed({ expectedCheckoutAt: at('14:00') })] });
  assert.equal(occupied.bookings.getBooking(1).checkInBlocker, 'ROOM_OCCUPIED');
  assert.ok(!occupied.bookings.getBooking(1).allowedActions.includes('CHECK_IN'));
  rejects(() => occupied.rentals.checkIn(1, { guestCount: 4 }), 'ROOM_OCCUPIED');

  const notReady = setup('13:50', { bookings: [heldBooking()], ...checkedOutSeed() });
  assert.equal(notReady.bookings.getBooking(1).checkInBlocker, 'ROOM_NOT_READY');
  rejects(() => notReady.rentals.checkIn(1, { guestCount: 4 }), 'ROOM_NOT_READY');

  const maintenance = setup('13:50', { bookings: [heldBooking({ roomId: 3 })] });
  assert.equal(maintenance.bookings.getBooking(1).checkInBlocker, 'ROOM_UNAVAILABLE');
  rejects(() => maintenance.rentals.checkIn(1, { guestCount: 4 }), 'ROOM_UNAVAILABLE');

  const earlier = heldBooking({ id: 2, start: at('13:30'), end: at('14:00'), contactName: 'Lê Văn A', phone: '093 000 0000' });
  const held = setup('13:50', { bookings: [heldBooking(), earlier] });
  assert.equal(held.bookings.getBooking(1).checkInBlocker, 'SLOT_CONFLICT');
  rejects(() => held.rentals.checkIn(1, { guestCount: 4 }), 'SLOT_CONFLICT');
  assert.equal(held.bookings.getBooking(2).checkInBlocker, null); // [13:50, 14:00) only touches DP001
  held.rentals.checkIn(2, { guestCount: 2 });
  assert.equal(held.bookings.getBooking(1).checkInBlocker, 'ROOM_OCCUPIED');
});

test('walk-in needs a name and phone, creates no booking and starts in the current cell', () => {
  const { bookings, rentals } = setup('10:10');
  rejects(() => rentals.walkIn({ ...walkIn, contactName: ' ', expectedCheckoutAt: at('11:00') }), 'VALIDATION_ERROR');
  rejects(() => rentals.walkIn({ ...walkIn, phone: '123', expectedCheckoutAt: at('11:00') }), 'VALIDATION_ERROR');
  rejects(() => rentals.walkIn({ ...walkIn, guestCount: 0, expectedCheckoutAt: at('11:00') }), 'VALIDATION_ERROR');
  const rental = rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('10:30') }); // shorter than the minimum: billing applies it
  assert.doesNotThrow(() => roomRentalSchema.parse(rental));
  assert.deepEqual([rental.booking, rental.checkInType, rental.status], [null, 'WALK_IN', 'IN_USE']);
  assert.deepEqual([rental.checkedInAt, rental.expectedCheckoutAt], [at('10:10'), at('10:30')]);
  assert.deepEqual(rental.snapshot, { hourlyRate: 60_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 });
  assert.equal(rental.estimatedAmount, 60_000);
  assert.equal(bookings.listBookings({ page: 1, pageSize: 10, search: '', status: null, roomId: null, sort: 'start-desc' }).pagination.total, 0);
  const [block] = blocksOf(bookings, 8);
  assert.deepEqual(block, {
    kind: 'RENTAL', start: at('10:10'), end: at('10:30'), bookingId: null, bookingCode: null, rentalId: rental.id,
    status: 'IN_USE', contactName: 'Khách lẻ Hùng', phone: '0912345678',
  });
});

test('walk-in rejects bad end times, busy rooms and too many guests', () => {
  const { rentals } = setup('10:10', { bookings: [heldBooking({ roomId: 8, start: at('11:00'), end: at('12:00') })], rentals: [rentalSeed({ roomId: 2 })] });
  rejects(() => rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('10:45') }), 'INVALID_TIME_RANGE');
  rejects(() => rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('10:00') }), 'INVALID_TIME_RANGE');
  rejects(() => rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('23:30') }), 'INVALID_TIME_RANGE');
  rejects(() => rentals.walkIn({ ...walkIn, expectedCheckoutAt: 'soon' }), 'INVALID_TIME_RANGE');
  rejects(() => rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('11:30') }), 'SLOT_CONFLICT');
  rejects(() => rentals.walkIn({ ...walkIn, roomId: 2, expectedCheckoutAt: at('11:00') }), 'ROOM_OCCUPIED');
  rejects(() => rentals.walkIn({ ...walkIn, roomId: 3, expectedCheckoutAt: at('11:00') }), 'ROOM_UNAVAILABLE');
  rejects(() => rentals.walkIn({ ...walkIn, roomId: 99, expectedCheckoutAt: at('11:00') }), 'ROOM_UNAVAILABLE');
  rejects(() => rentals.walkIn({ ...walkIn, guestCount: 5, expectedCheckoutAt: at('11:00') }), 'CAPACITY_EXCEEDED');
  assert.equal(rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('11:00') }).expectedCheckoutAt, at('11:00')); // touches the held booking
  const closed = setup('23:10');
  rejects(() => closed.rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('23:30') }), 'INVALID_TIME_RANGE');
});

test('an overstaying rental occupies time until now and leaves later cells bookable', () => {
  const { bookings, rentals, set } = setup('10:10');
  const rental = rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('11:00') });
  set('11:20');
  assert.equal(rentals.getRental(rental.id).overstay, true);
  assert.deepEqual(blocksOf(bookings, 8).map(({ start, end, status }) => ({ start, end, status })), [{ start: at('10:10'), end: at('11:20'), status: 'IN_USE' }]);
  const availability = bookings.getAvailability(today, 1);
  assert.doesNotThrow(() => roomAvailabilitySchema.parse(availability));
  assert.deepEqual(availability.rooms.find((room) => room.id === 8)?.busy, [{ start: at('10:10'), end: at('11:20') }]);
  const booking = bookings.createStaffBooking({ roomId: 8, start: at('12:00'), end: at('13:00'), guestCount: 2, contactName: 'Lê Văn B', phone: '0933333333', email: null });
  assert.equal(booking.checkInBlocker, 'TOO_EARLY');
  set('11:50');
  assert.equal(bookings.getBooking(booking.id).checkInBlocker, 'ROOM_OCCUPIED'); // Q18: out of scope
});

test('after an early checkout the rest of the plan is bookable, but check-in waits for readiness', () => {
  const { bookings, rentals, set } = setup('10:10', checkedOutSeed());
  // Checked out 09:00: occupied until the end of the current cell, labelled "awaiting ready".
  assert.deepEqual(blocksOf(bookings, 1).map(({ start, end, status, rentalId }) => ({ start, end, status, rentalId })), [{ start: at('08:00'), end: at('10:30'), status: 'AWAITING_READY', rentalId: 1 }]);
  const contactFields = { guestCount: 2, contactName: 'Lê Văn B', phone: '0933333333', email: null };
  // The planned interval ran to 12:00; the next free cell (10:30) is bookable at once.
  const booking = bookings.createStaffBooking({ roomId: 1, start: at('10:30'), end: at('11:30'), ...contactFields });
  set('10:20');
  assert.equal(bookings.getBooking(booking.id).checkInBlocker, 'ROOM_NOT_READY');
  rejects(() => rentals.checkIn(booking.id, { guestCount: 2 }), 'ROOM_NOT_READY');
  const rental = rentals.getRental(1);
  assert.deepEqual([rental.status, rental.readyBlockers, rental.allowedActions], ['CHECKED_OUT', ['ORDER_UNPAID'], ['CHECK_OUT']]);
  assert.deepEqual(rental.order, { id: 1, code: 'DH001', status: 'OPEN', roomCharge: 80_000, itemsAmount: 0, paidAmount: 0, total: 80_000 });
  assert.equal(rental.estimatedAmount, 80_000);
});

test('a completed rental draws no block and frees the room', () => {
  const { bookings } = setup('13:50', { bookings: [heldBooking()], ...checkedOutSeed({ readyConfirmedAt: at('09:30') }) });
  assert.deepEqual(blocksOf(bookings, 1).map((block) => block.kind), ['BOOKING']);
  assert.equal(bookings.getBooking(1).checkInBlocker, null);
});

test('check-in close to closing time keeps Vietnam dates on a UTC−8 device', () => {
  const late = heldBooking({ start: at('22:00'), end: at('23:00') });
  const { rentals } = setup('21:50', { bookings: [late] });
  const rental = rentals.checkIn(1, { guestCount: 2 });
  assert.deepEqual([rental.checkedInAt, rental.expectedCheckoutAt], [at('21:50'), at('23:00')]);
  assert.equal(rental.estimatedAmount, 100_000); // 70 → 75 minutes
});
