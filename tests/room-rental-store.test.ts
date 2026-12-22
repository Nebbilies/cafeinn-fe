import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { createFixtureState } = await import('../src/features/room-bookings/api/room-fixture-state.ts');
const { createRoomBookingStore, RoomBookingError } = await import('../src/features/room-bookings/api/room-booking-store.ts');
const { createRoomRentalStore } = await import('../src/features/room-bookings/api/room-rental-store.ts');
const { fixtureRooms } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { roomRentalSchema } = await import('../src/features/room-bookings/schemas/room-rental.schema.ts');
const { roomBookingSchema, roomScheduleSchema } = await import('../src/features/room-bookings/schemas/room-booking.schema.ts');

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
  return { bookings, rentals, clock, set, state };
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

const blocksOf = (store: ReturnType<typeof setup>['bookings'], roomId: number) => store.getSchedule({ date: today, guestCount: 1, pageSize: 50 }).items.find((room) => room.id === roomId)!.busyIntervals.map(({ startsAt, endsAt, ...rest }) => ({ start: startsAt, end: endsAt, ...rest }));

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
  rejects(() => rentals.checkIn(1, { guestCount: 0 }), 'INVALID_INPUT');
  rejects(() => rentals.checkIn(1, { guestCount: 1.5 }), 'INVALID_INPUT');
  rejects(() => rentals.checkIn(1, { guestCount: 7 }), 'ROOM_CAPACITY_EXCEEDED'); // P01 holds 6; the backend's code (B8)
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
  assert.deepEqual(bookings.getBooking(1).allowedActions, ['CHECK_IN', 'CANCEL']); // B11: no-show only after the grace
  set('14:45');
  assert.deepEqual(bookings.getBooking(1).allowedActions, ['CHECK_IN', 'CANCEL', 'MARK_NO_SHOW']);
  set('14:46'); // the expiry sweep (every 30 s) has released the hold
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
  rejects(() => rentals.walkIn({ ...walkIn, contactName: ' ', expectedCheckoutAt: at('11:00') }), 'INVALID_INPUT');
  rejects(() => rentals.walkIn({ ...walkIn, phone: '123', expectedCheckoutAt: at('11:00') }), 'INVALID_INPUT');
  rejects(() => rentals.walkIn({ ...walkIn, guestCount: 0, expectedCheckoutAt: at('11:00') }), 'INVALID_INPUT');
  const rental = rentals.walkIn({ ...walkIn, expectedCheckoutAt: at('10:30') }); // shorter than the minimum: billing applies it
  assert.doesNotThrow(() => roomRentalSchema.parse(rental));
  assert.deepEqual([rental.booking, rental.checkInType, rental.status], [null, 'WALK_IN', 'IN_USE']);
  assert.deepEqual([rental.checkedInAt, rental.expectedCheckoutAt], [at('10:10'), at('10:30')]);
  assert.deepEqual(rental.snapshot, { hourlyRate: 60_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 });
  assert.equal(rental.estimatedAmount, 60_000);
  assert.equal(bookings.listBookings({ page: 1, pageSize: 10, search: '', status: null, roomId: null, sort: 'start-desc' }).pagination.totalItems, 0);
  const [block] = blocksOf(bookings, 8);
  assert.deepEqual(block, {
    kind: 'RENTAL', start: at('10:10'), end: at('10:30'), rentalId: rental.id,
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
  rejects(() => rentals.walkIn({ ...walkIn, guestCount: 5, expectedCheckoutAt: at('11:00') }), 'ROOM_CAPACITY_EXCEEDED');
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
  const availability = bookings.getSchedule({ date: today, guestCount: 1, pageSize: 50 });
  assert.doesNotThrow(() => roomScheduleSchema.parse(availability));
  assert.deepEqual(availability.items.find((room) => room.id === 8)?.busyIntervals.map((item) => [item.startsAt, item.endsAt]), [[at('10:10'), at('11:20')]]);
  const booking = bookings.createStaffBooking({ roomId: 8, date: today, startTime: '12:00', endTime: '13:00', guestCount: 2, contactName: 'Lê Văn B', phone: '0933333333', email: null });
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
  const booking = bookings.createStaffBooking({ roomId: 1, date: today, startTime: '10:30', endTime: '11:30', ...contactFields });
  set('10:20');
  assert.equal(bookings.getBooking(booking.id).checkInBlocker, 'ROOM_NOT_READY');
  rejects(() => rentals.checkIn(booking.id, { guestCount: 2 }), 'ROOM_NOT_READY');
  const rental = rentals.getRental(1);
  assert.deepEqual([rental.status, rental.readyBlockers, rental.allowedActions], ['CHECKED_OUT', ['ORDER_UNPAID'], ['CHECK_OUT', 'PAY']]);
  assert.deepEqual(rental.order, { id: 1, code: 'DH001', status: 'OPEN', paymentState: 'UNPAID', roomCharge: 80_000, itemsAmount: 0, paidAmount: 0, total: 80_000 });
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

// Part 2: extension, transfer, checkout and readiness.

function rejectsWith(action: () => unknown, code: string, details: Record<string, unknown>) {
  assert.throws(action, (error: unknown) => error instanceof RoomBookingError && error.code === code
    && Object.entries(details).every(([key, value]) => assert.deepEqual((error.details as Record<string, unknown>)[key], value) === undefined));
}

/** P01 booking 14:00–16:00 checked in at 14:00 with five guests; extra seed rows are added. */
function checkedInAt14(seed: Partial<Seed> = {}) {
  const context = setup('14:00', { ...seed, bookings: [heldBooking(), ...(seed.bookings ?? [])] });
  const rental = context.rentals.checkIn(1, { guestCount: 5 });
  const at2 = (time: string) => {
    const [hours, minutes, seconds = '0'] = time.split(':');
    context.clock.value = new Date(Date.parse(at(`${hours}:${minutes}`)) + Number(seconds) * 1000);
  };
  return { ...context, rental, setSeconds: at2 };
}

test('E9 checkout records the charge once; a retry returns the stored result', () => {
  const { bookings, rentals, rental, set } = checkedInAt14();
  set('16:00');
  const result = rentals.checkOut(rental.id);
  assert.doesNotThrow(() => roomRentalSchema.parse(result));
  assert.deepEqual([result.status, result.endReason, result.checkedOutAt], ['CHECKED_OUT', 'CHECKED_OUT', at('16:00')]);
  assert.deepEqual(result.billing, { actualMinutes: 120, billableMinutes: 120, amount: 160_000 });
  assert.deepEqual(result.order, { id: 1, code: 'DH001', status: 'OPEN', paymentState: 'UNPAID', roomCharge: 160_000, itemsAmount: 0, paidAmount: 0, total: 160_000 });
  assert.deepEqual([result.readyBlockers, result.allowedActions], [['ORDER_UNPAID'], ['CHECK_OUT', 'PAY']]);
  set('16:20');
  assert.deepEqual(rentals.checkOut(rental.id), result);
  const booking = bookings.getBooking(1);
  assert.deepEqual([booking.status, booking.rental], ['CHECKED_IN', { id: rental.id, status: 'CHECKED_OUT' }]);
  rejects(() => rentals.checkOut(99), 'RENTAL_NOT_FOUND');
});

test('E10 a later room rate change never touches the snapshot', () => {
  const { bookings, rentals, rental, set, state } = checkedInAt14();
  set('15:00');
  const room = state.rooms.find((item) => item.id === 1)!;
  room.hourlyRate = 100_000; // BL-054 edit
  set('16:00');
  assert.equal(rentals.checkOut(rental.id).billing?.amount, 160_000);
  const next = bookings.createStaffBooking({ roomId: 1, date: today, startTime: '17:00', endTime: '18:00', guestCount: 2, contactName: 'Lê Văn B', phone: '0933333333', email: null });
  assert.equal(next.estimate.amount, 100_000); // B4: the estimate follows the edited rate
});

test('extension moves the expected checkout in 30-minute steps inside opening hours, without money', () => {
  const later = heldBooking({ id: 2, start: at('17:00'), end: at('18:00'), contactName: 'Lê Văn B', phone: '0933333333' });
  const { rentals, rental, set } = checkedInAt14({ bookings: [later] });
  assert.ok(rental.allowedActions.includes('EXTEND'));
  set('14:30');
  const extended = rentals.extendRental(rental.id, { expectedCheckoutAt: at('16:30') });
  assert.deepEqual([extended.expectedCheckoutAt, extended.billing, extended.order, extended.estimatedAmount], [at('16:30'), null, null, 200_000]);
  assert.equal(rentals.extendRental(rental.id, { expectedCheckoutAt: at('15:30') }).expectedCheckoutAt, at('15:30')); // −30 twice
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: at('16:45') }), 'INVALID_EXTENSION');
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: at('14:30') }), 'INVALID_EXTENSION');
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: at('14:00') }), 'INVALID_EXTENSION');
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: at('23:30') }), 'INVALID_EXTENSION');
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: 'later' }), 'INVALID_EXTENSION');
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: at('17:30') }), 'SLOT_CONFLICT');
  const touching = rentals.extendRental(rental.id, { expectedCheckoutAt: at('17:00') });
  assert.equal(touching.expectedCheckoutAt, at('17:00'));
  assert.ok(touching.allowedActions.includes('EXTEND')); // shortening is still possible
  set('17:00');
  rentals.checkOut(rental.id);
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: at('17:30') }), 'RENTAL_NOT_IN_USE');
});

test('the nearest grid point after now is a valid extension target, even within the current half hour', () => {
  const { rentals, rental, set } = checkedInAt14();
  set('14:10');
  assert.equal(rentals.extendRental(rental.id, { expectedCheckoutAt: at('14:30') }).expectedCheckoutAt, at('14:30'));
  rejects(() => rentals.extendRental(rental.id, { expectedCheckoutAt: at('14:00') }), 'INVALID_EXTENSION');
});

test('extension is not offered when no other 30-minute target is left', () => {
  const late = heldBooking({ start: at('22:00'), end: at('23:00') });
  const { rentals, set } = setup('21:50', { bookings: [late] });
  const rental = rentals.checkIn(1, { guestCount: 2 });
  assert.ok(rental.allowedActions.includes('EXTEND')); // 22:30 is a valid shorter target
  set('22:40');
  assert.deepEqual(rentals.getRental(rental.id).allowedActions, ['MOVE', 'CHECK_OUT']);
});

/** Rooms around P01 for transfer tests: P04 not ready, P08 occupied, P09 held from 15:00. */
const transferSeed = (): Partial<Seed> => ({
  bookings: [heldBooking({ id: 2, roomId: 9, start: at('15:00'), end: at('16:00'), contactName: 'Lê Văn B', phone: '0933333333' })],
  rentals: [
    rentalSeed({ id: 10, roomId: 4, checkedOutAt: at('09:00'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 }, orderId: 10 }),
    rentalSeed({ id: 11, roomId: 8, expectedCheckoutAt: at('18:00') }),
  ],
  orders: [{ id: 10, rentalIds: [10], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0 }],
});

test('E11 transfer ends the old rental without minimum and starts a new one on the same order', () => {
  const { bookings, rentals, rental, set } = checkedInAt14(transferSeed());
  set('14:20');
  const options = rentals.moveOptions(rental.id);
  const reasonOf = (code: string) => options.rooms.find((room) => room.code === code);
  assert.equal(options.currentCharge, 40_000);
  assert.equal(reasonOf('P01'), undefined); // the current room is not offered
  assert.deepEqual(reasonOf('P06'), { id: 6, code: 'P06', name: 'Phòng Mây', capacity: 8, available: true, reason: null });
  assert.deepEqual(
    ['P02', 'P03', 'P04', 'P08', 'P09'].map((code) => reasonOf(code)?.reason),
    ['CAPACITY_EXCEEDED', 'ROOM_UNAVAILABLE', 'ROOM_NOT_READY', 'ROOM_OCCUPIED', 'SLOT_CONFLICT'],
  );
  for (const [roomId, reason] of [[2, 'CAPACITY_EXCEEDED'], [3, 'ROOM_UNAVAILABLE'], [4, 'ROOM_NOT_READY'], [8, 'ROOM_OCCUPIED'], [9, 'SLOT_CONFLICT'], [99, 'ROOM_UNAVAILABLE']] as const) {
    rejectsWith(() => rentals.moveRental(rental.id, { roomId }), 'MOVE_TARGET_UNAVAILABLE', { reason });
  }
  rejects(() => rentals.moveRental(rental.id, { roomId: 1 }), 'INVALID_INPUT');

  const { from, to } = rentals.moveRental(rental.id, { roomId: 6 });
  assert.deepEqual([from.status, from.endReason, from.checkedOutAt, from.movedToRentalId], ['CHECKED_OUT', 'MOVED', at('14:20'), to.id]);
  assert.deepEqual(from.billing, { actualMinutes: 20, billableMinutes: 30, amount: 40_000 });
  assert.deepEqual([from.readyBlockers, from.allowedActions], [[], ['CONFIRM_READY']]); // R16a; checkout belongs to the new rental
  assert.deepEqual(rentals.checkOut(from.id), from); // stored result, nothing written
  assert.deepEqual([to.status, to.room.code, to.checkedInAt, to.expectedCheckoutAt, to.movedFromRentalId], ['IN_USE', 'P06', at('14:20'), at('16:00'), from.id]);
  assert.deepEqual([to.booking, to.contactName, to.guestCount], [{ id: 1, code: 'DP001' }, 'Nguyễn Minh Anh', 5]);
  assert.deepEqual(to.snapshot, { hourlyRate: 80_000, minimumDurationMinutes: 30, roundingBlockMinutes: 15 }); // not P06's 100,000
  assert.deepEqual([from.order?.code, to.order?.code, to.order?.roomCharge], ['DH011', 'DH011', 40_000]);
  assert.deepEqual(bookings.getBooking(1).rental, { id: to.id, status: 'IN_USE' });
  rejects(() => rentals.moveRental(from.id, { roomId: 7 }), 'RENTAL_NOT_IN_USE');

  set('16:10');
  const done = rentals.checkOut(to.id);
  assert.deepEqual(done.billing, { actualMinutes: 110, billableMinutes: 120, amount: 160_000 });
  assert.deepEqual([done.order?.roomCharge, done.order?.total, rentals.getRental(from.id).order?.total], [200_000, 200_000, 200_000]);
});

test('the old room blocks check-in until it is confirmed ready, which R16a allows at once', () => {
  const { rentals, rental, set } = checkedInAt14();
  set('14:20');
  const { from } = rentals.moveRental(rental.id, { roomId: 6 });
  rejects(() => rentals.walkIn({ ...walkIn, roomId: 1, expectedCheckoutAt: at('15:00') }), 'ROOM_NOT_READY');
  const ready = rentals.confirmReady(from.id);
  assert.deepEqual([ready.status, ready.allowedActions, ready.order?.paidAmount], ['COMPLETED', [], 0]); // order still unpaid
  assert.equal(rentals.walkIn({ ...walkIn, roomId: 1, expectedCheckoutAt: at('15:00') }).room.code, 'P01');
});

/** Bills a transfer chain through the store and returns each rental's minimum and billing. */
function storeChain(moves: Array<[time: string, roomId: number]>, out: string) {
  const { rentals, rental, set } = checkedInAt14();
  let current = rental;
  const ended = [];
  for (const [time, roomId] of moves) {
    set(time);
    const { from, to } = rentals.moveRental(current.id, { roomId });
    ended.push(from);
    current = to;
  }
  set(out);
  const last = rentals.checkOut(current.id);
  const chain = [...ended, last].map((item) => ({ minimum: item.snapshot.minimumDurationMinutes, ...item.billing! }));
  return { chain, total: last.order!.roomCharge };
}

test('E11–E13 through the store: the remaining minimum is fixed at each transfer', () => {
  assert.deepEqual(storeChain([['14:20', 6]], '16:10'), {
    chain: [{ minimum: 60, actualMinutes: 20, billableMinutes: 30, amount: 40_000 }, { minimum: 30, actualMinutes: 110, billableMinutes: 120, amount: 160_000 }],
    total: 200_000,
  });
  assert.deepEqual(storeChain([['15:50', 6]], '16:00'), {
    chain: [{ minimum: 60, actualMinutes: 110, billableMinutes: 120, amount: 160_000 }, { minimum: 0, actualMinutes: 10, billableMinutes: 15, amount: 20_000 }],
    total: 180_000,
  });
  assert.deepEqual(storeChain([['14:20', 6], ['14:40', 7]], '15:30'), {
    chain: [
      { minimum: 60, actualMinutes: 20, billableMinutes: 30, amount: 40_000 },
      { minimum: 30, actualMinutes: 20, billableMinutes: 30, amount: 40_000 },
      { minimum: 0, actualMinutes: 50, billableMinutes: 60, amount: 80_000 },
    ],
    total: 160_000,
  });
});

/** Everything the fixture state holds, to prove that a rejected call wrote nothing. */
const stateDump = (state: ReturnType<typeof setup>['state']) => JSON.stringify([state.bookings, state.rentals, state.orders]);

test('an overstaying guest can still move: the new rental ends at the next 30-minute mark', () => {
  const { rentals, rental, set } = checkedInAt14();
  set('16:10');
  const before = rentals.getRental(rental.id);
  assert.equal(before.overstay, true);
  assert.equal(before.estimatedAmount, 180_000); // at now: 130 → 135 minutes, not at 16:00
  assert.ok(before.allowedActions.includes('MOVE'));
  const { from, to } = rentals.moveRental(rental.id, { roomId: 6 });
  assert.deepEqual([from.checkedOutAt, from.billing], [at('16:10'), { actualMinutes: 130, billableMinutes: 135, amount: 180_000 }]);
  assert.deepEqual([to.checkedInAt, to.expectedCheckoutAt, to.overstay, to.estimatedAmount], [at('16:10'), at('16:30'), false, 40_000]);
  assert.deepEqual(rentals.getRental(from.id), from);
  assert.deepEqual(rentals.getRental(to.id), to);
  assert.doesNotThrow(() => roomRentalSchema.parse(to));

  // Exactly on a mark the next one is 30 minutes later.
  const onMark = checkedInAt14();
  onMark.set('16:30');
  assert.equal(onMark.rentals.moveRental(onMark.rental.id, { roomId: 6 }).to.expectedCheckoutAt, at('17:00'));
  // A guest still inside the plan keeps the planned end.
  const inPlan = checkedInAt14();
  inPlan.set('15:10');
  assert.equal(inPlan.rentals.moveRental(inPlan.rental.id, { roomId: 6 }).to.expectedCheckoutAt, at('16:00'));
});

test('a transfer whose next 30-minute mark is after closing is refused and writes nothing', () => {
  const { rentals, state, set } = setup('21:50', { bookings: [heldBooking({ start: at('22:00'), end: at('23:00') })] });
  const rental = rentals.checkIn(1, { guestCount: 2 });
  set('23:10');
  assert.ok(!rentals.getRental(rental.id).allowedActions.includes('MOVE'));
  const before = stateDump(state);
  rejects(() => rentals.moveRental(rental.id, { roomId: 6 }), 'INVALID_TIME_RANGE');
  assert.equal(stateDump(state), before);
  assert.equal(rentals.getRental(rental.id).status, 'IN_USE');
});

test('an overstaying transfer checks the target room up to the new end and writes nothing on conflict', () => {
  const held = heldBooking({ id: 2, roomId: 6, start: at('16:15'), end: at('17:00'), contactName: 'Lê Văn B', phone: '0933333333' });
  const { rentals, rental, state, set } = checkedInAt14({ bookings: [held] });
  set('16:10');
  assert.equal(rentals.moveOptions(rental.id).rooms.find((room) => room.id === 6)?.reason, 'SLOT_CONFLICT');
  const before = stateDump(state);
  rejectsWith(() => rentals.moveRental(rental.id, { roomId: 6 }), 'MOVE_TARGET_UNAVAILABLE', { reason: 'SLOT_CONFLICT' });
  assert.equal(stateDump(state), before);
});

/** A clock that moves one second forward on every read, from `start`. */
function tickingClock(clock: { value: Date }, start: string) {
  let next = Date.parse(start);
  Object.defineProperty(clock, 'value', { get: () => new Date((next += 1000) - 1000) });
}

const minutesBetween = (from: string, to: string) => Math.floor((Date.parse(to) - Date.parse(from)) / 60_000);

test('checkout bills at the same instant it records, even when the clock moves during the call', () => {
  const { rentals, rental, clock } = checkedInAt14();
  tickingClock(clock, new Date(Date.parse(at('14:59')) + 58_000).toISOString());
  const done = rentals.checkOut(rental.id);
  assert.equal(done.billing?.actualMinutes, minutesBetween(done.checkedInAt, done.checkedOutAt!));
});

test('a transfer ends the old rental and starts the new one at one instant', () => {
  const { rentals, rental, clock } = checkedInAt14();
  tickingClock(clock, new Date(Date.parse(at('14:29')) + 58_000).toISOString());
  const { from, to } = rentals.moveRental(rental.id, { roomId: 6 });
  assert.equal(from.checkedOutAt, to.checkedInAt);
  assert.equal(from.billing?.actualMinutes, minutesBetween(from.checkedInAt, from.checkedOutAt!));
});

test('ready needs a settled order without pending items; checkout never sets it', () => {
  const { bookings, rentals, rental, set, state } = checkedInAt14();
  rejectsWith(() => rentals.confirmReady(rental.id), 'ROOM_NOT_READY_TO_CONFIRM', { readyBlockers: [] });
  set('16:00');
  const out = rentals.checkOut(rental.id);
  assert.equal(out.status, 'CHECKED_OUT');
  rejectsWith(() => rentals.confirmReady(rental.id), 'ROOM_NOT_READY_TO_CONFIRM', { readyBlockers: ['ORDER_UNPAID'] });
  const order = state.orders.find((item) => item.id === out.order!.id)!;
  Object.assign(order, { status: 'PAID', paidAmount: 160_000, pendingItems: 1 }); // BL-060 payment, BL-058 item
  assert.deepEqual(rentals.getRental(rental.id).readyBlockers, ['ITEMS_PENDING']);
  order.pendingItems = 0;
  assert.deepEqual(rentals.getRental(rental.id).allowedActions, ['CHECK_OUT', 'CONFIRM_READY']);
  const ready = rentals.confirmReady(rental.id);
  assert.deepEqual([ready.status, ready.allowedActions, ready.readyBlockers], ['COMPLETED', [], []]);
  assert.deepEqual(rentals.confirmReady(rental.id), ready); // a retry changes nothing
  assert.deepEqual(blocksOf(bookings, 1), []);
  assert.equal(rentals.walkIn({ ...walkIn, roomId: 1, expectedCheckoutAt: at('17:00') }).status, 'IN_USE');
});

test('D11 the preview and the result can differ across a block boundary', () => {
  const { rentals, rental, setSeconds } = checkedInAt14();
  setSeconds('15:15:50');
  assert.deepEqual(rentals.checkoutPreview(rental.id), {
    at: new Date(Date.parse(at('15:15')) + 50_000).toISOString(), actualMinutes: 75, billableMinutes: 75, roomCharge: 100_000, itemsAmount: 0, total: 100_000,
  });
  setSeconds('15:16:10');
  const result = rentals.checkOut(rental.id);
  assert.deepEqual([result.billing?.billableMinutes, result.billing?.amount], [90, 120_000]);
  rejects(() => rentals.checkoutPreview(rental.id), 'RENTAL_NOT_IN_USE');
});

test('the preview of a moved guest includes the charges already on the order', () => {
  const { rentals, rental, set } = checkedInAt14();
  set('14:20');
  const { to } = rentals.moveRental(rental.id, { roomId: 6 });
  set('16:10');
  const preview = rentals.checkoutPreview(to.id);
  assert.deepEqual([preview.actualMinutes, preview.billableMinutes, preview.roomCharge, preview.total], [110, 120, 200_000, 200_000]);
});

// Seed: the same-day demo of the rental flow (spec "Fixture limitations and demo seed").

const { createFixtureSeed } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');

function seeded(time: string) {
  const clock = { value: new Date(at(time)) };
  const state = createFixtureState({ now: () => clock.value, rooms: fixtureRooms(), seed: createFixtureSeed(clock.value) });
  const set = (value: string) => { clock.value = new Date(at(value)); };
  return { bookings: createRoomBookingStore(state), rentals: createRoomRentalStore(state), state, set };
}

const rentalIdOn = (store: ReturnType<typeof seeded>['bookings'], code: string) => store.getSchedule({ date: today, guestCount: 1, pageSize: 50 }).items.find((room) => room.code === code)!.busyIntervals.find((block) => block.kind === 'RENTAL')?.rentalId;

test('the seed demonstrates every step of the rental flow at 10:10', () => {
  const { bookings, rentals } = seeded('10:10');
  const schedule = bookings.getSchedule({ date: today, guestCount: 1, pageSize: 50 });
  const blocks = (code: string) => schedule.items.find((room) => room.code === code)!.busyIntervals.map((block) => block.status);
  assert.deepEqual([blocks('P02'), blocks('P04'), blocks('P05'), blocks('P07'), blocks('P08')], [['IN_USE'], ['AWAITING_READY'], ['AWAITING_READY'], ['HELD'], []]);

  const p07 = bookings.getBooking(schedule.items.find((room) => room.code === 'P07')!.busyIntervals[0].bookingId!);
  assert.deepEqual([p07.allowedActions, p07.checkInBlocker], [['CHECK_IN', 'CANCEL'], null]); // inside the hold grace: no no-show yet (B11)

  const p02 = rentals.getRental(rentalIdOn(bookings, 'P02')!);
  assert.deepEqual([p02.status, p02.checkInType, p02.allowedActions], ['IN_USE', 'BOOKED', ['EXTEND', 'MOVE', 'CHECK_OUT']]);
  assert.ok(rentals.moveOptions(p02.id).rooms.some((room) => room.code === 'P08' && room.available));

  const p04 = rentals.getRental(rentalIdOn(bookings, 'P04')!);
  assert.deepEqual([p04.status, p04.checkInType, p04.readyBlockers, p04.allowedActions], ['CHECKED_OUT', 'WALK_IN', ['ORDER_UNPAID'], ['CHECK_OUT', 'PAY']]);
  assert.deepEqual([p04.billing?.amount, p04.order?.status, p04.order?.paidAmount], [80_000, 'OPEN', 0]); // 30 minutes, minimum 60

  const p05 = rentals.getRental(rentalIdOn(bookings, 'P05')!);
  assert.deepEqual([p05.status, p05.readyBlockers, p05.allowedActions], ['CHECKED_OUT', [], ['CHECK_OUT', 'CONFIRM_READY']]);
  assert.deepEqual([p05.order?.status, p05.order?.paidAmount, p05.order?.total], ['PAID', 60_000, 60_000]);

  assert.equal(rentals.walkIn({ ...walkIn, roomId: 8, expectedCheckoutAt: at('11:00') }).status, 'IN_USE'); // P08 is free now
  assert.equal(bookings.listBookings({ page: 1, pageSize: 10, search: '', status: null, roomId: null, sort: 'start-desc' }).pagination.totalItems, 16);
});

test('outside 07:30–21:30 the seed has bookings only', () => {
  const { bookings, state } = seeded('22:00');
  assert.deepEqual(state.rentals, []);
  assert.ok(bookings.getSchedule({ date: today, guestCount: 1, pageSize: 50 }).items.every((room) => room.busyIntervals.every((block) => block.kind === 'BOOKING')));
});

test('seeded transfers carry the remaining minimum (E12- and E13-shaped, P02 at 60,000 ₫/h from 09:30)', () => {
  // E13 shape: two transfers; the minimum falls 60 → 15 → 0.
  const twice = seeded('10:10');
  const first = twice.rentals.moveRental(rentalIdOn(twice.bookings, 'P02')!, { roomId: 8 });
  twice.set('10:20');
  const second = twice.rentals.moveRental(first.to.id, { roomId: 6 });
  twice.set('10:30');
  const last = twice.rentals.checkOut(second.to.id);
  assert.deepEqual(
    [first.from, second.from, last].map((rental) => [rental.snapshot.minimumDurationMinutes, rental.billing?.billableMinutes, rental.billing?.amount]),
    [[60, 45, 45_000], [15, 15, 15_000], [0, 15, 15_000]],
  );
  assert.equal(last.order?.roomCharge, 75_000);
  assert.deepEqual([first.from.readyBlockers, first.from.allowedActions], [[], ['CONFIRM_READY']]); // R16a

  // E12 shape: one transfer after the minimum is used up; the new rental owes no minimum.
  const late = seeded('10:10');
  late.set('10:40');
  const move = late.rentals.moveRental(rentalIdOn(late.bookings, 'P02')!, { roomId: 8 });
  late.set('10:50');
  const out = late.rentals.checkOut(move.to.id);
  assert.deepEqual([move.from.billing?.billableMinutes, move.to.snapshot.minimumDurationMinutes, out.billing?.billableMinutes], [75, 0, 15]);
  assert.equal(out.order?.roomCharge, 90_000); // 75,000 + 15,000
});

test('D23: extension and transfer accept an optional reason, which the fixture does not store', () => {
  const { rentals, set } = setup('14:00', { bookings: [heldBooking()] });
  const rental = rentals.checkIn(1, { guestCount: 2 });
  set('14:20');
  const extended = rentals.extendRental(rental.id, { expectedCheckoutAt: at('16:30'), reason: 'Khách học thêm' });
  assert.equal(extended.expectedCheckoutAt, at('16:30'));
  assert.ok(!JSON.stringify(extended).includes('Khách học thêm'));
  const { to } = rentals.moveRental(rental.id, { roomId: 6, reason: 'Phòng ồn' });
  assert.equal(to.room.id, 6);
});

test('D28: confirming a completed rental again returns it unchanged', () => {
  const { rentals } = setup('10:00', { rentals: [rentalSeed({ checkedOutAt: at('09:00'), endReason: 'CHECKED_OUT', billing: { actualMinutes: 60, billableMinutes: 60, amount: 80_000 }, orderId: 1 })], orders: [{ id: 1, rentalIds: [1], status: 'PAID', itemsAmount: 0, pendingItems: 0, paidAmount: 80_000 }] });
  const first = rentals.confirmReady(1);
  assert.equal(first.status, 'COMPLETED');
  assert.deepEqual(rentals.confirmReady(1), first);
});
