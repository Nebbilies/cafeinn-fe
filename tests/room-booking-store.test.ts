import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'Europe/London';

const { createRoomBookingStore, RoomBookingError } = await import('../src/features/room-bookings/api/room-booking-store.ts');
const { createFixtureSeed, fixtureRooms, roomBookingFixturePolicy } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { emptyRoomBookingCriteria } = await import('../src/features/room-bookings/room-booking-list.ts');
const { roomAvailabilitySchema } = await import('../src/features/room-bookings/schemas/room-booking.schema.ts');

const today = '2026-12-05';
const at = (time: string, date = today) => toInstant(date, parseTime(time));

function setup(time = '08:00') {
  const clock = { value: new Date(at(time)) };
  const store = createRoomBookingStore({ now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [] } });
  const advance = (minutes: number) => { clock.value = new Date(clock.value.getTime() + minutes * 60_000); };
  return { store, clock, advance };
}

const contact = { contactName: 'Nguyễn Minh Anh', phone: '090 123 4567', email: 'minhanh@example.com' };

function bookOnline(store: ReturnType<typeof setup>['store'], overrides: Record<string, unknown> = {}) {
  const input = { roomId: 1, start: at('10:00'), end: at('12:00'), guestCount: 4, ...contact, verificationCode: '123456', ...overrides };
  store.requestVerification(input.email as string, 'ROOM_BOOKING');
  return store.createOnlineBooking(input as never);
}

function rejects(action: () => unknown, code: string) {
  assert.throws(action, (error: unknown) => error instanceof RoomBookingError && error.code === code);
}

test('online booking verifies the code, holds the room and returns a DP code with the estimate', () => {
  const { store } = setup();
  const verification = store.requestVerification('minhanh@example.com', 'ROOM_BOOKING');
  assert.equal(verification.maskedEmail, 'm***@example.com');
  assert.equal(verification.expiresAt, at('08:10'));
  const { booking, confirmationEmailSent } = store.createOnlineBooking({ roomId: 1, start: at('10:00'), end: at('12:00'), guestCount: 4, ...contact, verificationCode: '123456' });
  assert.equal(confirmationEmailSent, true);
  assert.equal(booking.code, 'DP001');
  assert.equal(booking.status, 'HELD');
  assert.equal(booking.channel, 'ONLINE');
  assert.equal(booking.estimatedAmount, 160_000);
  assert.deepEqual(booking.room, { id: 1, code: 'P01', name: 'Phòng Mộc' });
});

test('guest availability exposes busy intervals only and hides rooms below the guest count', () => {
  const { store } = setup();
  bookOnline(store);
  const availability = store.getAvailability(today, 5);
  assert.doesNotThrow(() => roomAvailabilitySchema.parse(availability)); // strict: no extra fields
  const text = JSON.stringify(availability);
  assert.ok(!text.includes('DP001') && !text.includes('Nguyễn') && !text.includes('090') && !text.includes('example.com'));
  assert.ok(availability.rooms.every((room) => room.capacity >= 5));
  assert.deepEqual(availability.rooms.find((room) => room.id === 1)?.busy, [{ start: at('10:00'), end: at('12:00') }]);
  assert.equal(availability.rooms.find((room) => room.code === 'P03')?.status, 'MAINTENANCE');
  assert.deepEqual(availability.bookingWindow, { firstDate: today, lastDate: '2026-12-11' });
  assert.deepEqual([availability.opensAt, availability.closesAt, availability.slotMinutes], ['07:00', '23:00', 30]);
});

test('rejects room conflicts but accepts adjacent bookings', () => {
  const { store } = setup();
  bookOnline(store);
  rejects(() => bookOnline(store, { start: at('11:30'), end: at('12:30'), phone: '0911111111', email: 'other@example.com' }), 'SLOT_CONFLICT');
  const adjacent = bookOnline(store, { start: at('12:00'), end: at('13:00'), phone: '0911111111', email: 'other@example.com' });
  assert.equal(adjacent.booking.code, 'DP002');
});

test('rejects overlapping bookings for the same guest by phone or by email, in any room', () => {
  const { store } = setup();
  bookOnline(store);
  rejects(() => bookOnline(store, { roomId: 2, guestCount: 2, phone: '090.123.4567', email: 'new@example.com' }), 'GUEST_OVERLAP');
  rejects(() => bookOnline(store, { roomId: 2, guestCount: 2, phone: '0999999999', email: 'MINHANH@example.com' }), 'GUEST_OVERLAP');
  assert.equal(bookOnline(store, { roomId: 2, guestCount: 2, phone: '0999999999', email: 'new@example.com' }).booking.room.code, 'P02');
});

test('enforces maintenance, capacity, minimum duration, opening hours, past time and the 7-day horizon', () => {
  const { store } = setup();
  rejects(() => bookOnline(store, { roomId: 3, guestCount: 2 }), 'ROOM_UNAVAILABLE');
  rejects(() => bookOnline(store, { guestCount: 7 }), 'CAPACITY_EXCEEDED');
  rejects(() => bookOnline(store, { end: at('10:30') }), 'BELOW_MINIMUM_DURATION');
  rejects(() => bookOnline(store, { start: at('22:30'), end: at('23:30') }), 'INVALID_TIME_RANGE');
  rejects(() => bookOnline(store, { start: at('07:00'), end: at('08:30') }), 'INVALID_TIME_RANGE');
  rejects(() => bookOnline(store, { start: at('10:00', '2026-12-12'), end: at('12:00', '2026-12-12') }), 'INVALID_TIME_RANGE');
  assert.equal(bookOnline(store, { start: at('10:00', '2026-12-11'), end: at('12:00', '2026-12-11') }).booking.status, 'HELD');
});

test('verification codes expire after 10 minutes and are invalidated after 5 wrong attempts', () => {
  const { store, advance } = setup();
  store.requestVerification('minhanh@example.com', 'ROOM_BOOKING');
  const input = { roomId: 1, start: at('10:00'), end: at('12:00'), guestCount: 4, ...contact, verificationCode: '000000' };
  assert.throws(() => store.createOnlineBooking(input), (error: InstanceType<typeof RoomBookingError>) => error.code === 'OTP_INVALID' && error.remainingAttempts === 4);
  for (let attempt = 0; attempt < 3; attempt += 1) assert.throws(() => store.createOnlineBooking(input));
  rejects(() => store.createOnlineBooking(input), 'OTP_ATTEMPTS_EXCEEDED');
  rejects(() => store.createOnlineBooking({ ...input, verificationCode: '123456' }), 'OTP_ATTEMPTS_EXCEEDED');
  store.requestVerification('minhanh@example.com', 'ROOM_BOOKING');
  advance(11);
  rejects(() => store.createOnlineBooking({ ...input, verificationCode: '123456' }), 'OTP_EXPIRED');
  // A code for the lookup purpose cannot confirm a booking.
  store.requestVerification('minhanh@example.com', 'BOOKING_LOOKUP');
  rejects(() => store.createOnlineBooking({ ...input, verificationCode: '123456' }), 'OTP_EXPIRED');
});

test('a failed confirmation email keeps the booking', () => {
  const { store } = setup();
  const result = bookOnline(store, { email: 'fail-email@example.com' });
  assert.equal(result.confirmationEmailSent, false);
  assert.equal(store.getBooking(result.booking.id).status, 'HELD');
});

test('staff can book without email; the same rules still apply', () => {
  const { store } = setup();
  const booking = store.createStaffBooking({ roomId: 1, start: at('10:00'), end: at('12:00'), guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email: null });
  assert.equal(booking.channel, 'STAFF_ASSISTED');
  assert.equal(booking.email, null);
  rejects(() => store.createStaffBooking({ roomId: 2, start: at('11:00'), end: at('12:00'), guestCount: 2, contactName: 'Lê Hoài Nam', phone: '093 345 6789', email: null }), 'GUEST_OVERLAP');
  rejects(() => store.createStaffBooking({ roomId: 1, start: at('10:00'), end: at('12:00'), guestCount: 4, contactName: '', phone: '123', email: null }), 'VALIDATION_ERROR');
});

test('guest lookup shows only that email, newest first, with cancellation until 6 hours before start', () => {
  const { store, advance } = setup('08:00');
  bookOnline(store, { start: at('15:00'), end: at('17:00') }); // DP001, deadline 09:00
  bookOnline(store, { start: at('10:00', '2026-12-06'), end: at('12:00', '2026-12-06') }); // DP002
  bookOnline(store, { roomId: 2, guestCount: 2, phone: '0999999999', email: 'someone@example.com' }); // DP003
  store.requestVerification('MinhAnh@example.com', 'BOOKING_LOOKUP');
  rejects(() => store.lookupBookings('minhanh@example.com', '111111'), 'OTP_INVALID');
  const lookup = store.lookupBookings('minhanh@example.com', '123456');
  assert.deepEqual(lookup.bookings.map((booking) => booking.code), ['DP002', 'DP001']);
  assert.deepEqual(lookup.bookings[1].allowedActions, ['CANCEL']);
  advance(61); // 09:01: past the deadline for DP001; the first token has expired
  rejects(() => store.cancelAsGuest(2, lookup.token), 'LOOKUP_EXPIRED');
  store.requestVerification('minhanh@example.com', 'BOOKING_LOOKUP');
  const later = store.lookupBookings('minhanh@example.com', '123456');
  assert.deepEqual(later.bookings.find((booking) => booking.code === 'DP001')?.allowedActions, []);
  rejects(() => store.cancelAsGuest(1, later.token), 'BOOKING_NOT_CANCELLABLE');
  rejects(() => store.cancelAsGuest(3, later.token), 'BOOKING_NOT_FOUND');
  const cancelled = store.cancelAsGuest(2, later.token);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.deepEqual(cancelled.allowedActions, []);
});

test('staff can cancel any held booking and mark no-show once the start has passed', () => {
  const { store, advance } = setup('08:00');
  const { booking } = bookOnline(store, { start: at('09:00'), end: at('11:00') });
  assert.deepEqual(store.getBooking(booking.id).allowedActions, ['CANCEL']);
  assert.equal(store.getBooking(booking.id).checkInBlocker, 'TOO_EARLY');
  rejects(() => store.markNoShow(booking.id), 'BOOKING_NOT_CANCELLABLE');
  advance(60);
  assert.deepEqual(store.getBooking(booking.id).allowedActions, ['CHECK_IN', 'CANCEL', 'MARK_NO_SHOW']); // R3/R4: inside the check-in window, room free
  assert.equal(store.markNoShow(booking.id).status, 'NO_SHOW');
  // The rest of the time is free again.
  assert.deepEqual(store.getAvailability(today, 1).rooms.find((room) => room.id === 1)?.busy, []);
  rejects(() => store.cancelAsStaff(booking.id), 'BOOKING_NOT_CANCELLABLE');
  const second = store.createStaffBooking({ roomId: 2, start: at('13:00'), end: at('14:00'), guestCount: 2, contactName: 'Lan', phone: '0922223333', email: null });
  assert.equal(store.cancelAsStaff(second.id).status, 'CANCELLED');
});

test('an unattended hold becomes NO_SHOW 45 minutes after its start and frees the room', () => {
  const { store, advance } = setup('08:00');
  const { booking } = bookOnline(store, { start: at('09:00'), end: at('11:00') });
  advance(60 + 44); // 09:44
  assert.equal(store.getBooking(booking.id).status, 'HELD');
  assert.equal(store.getAvailability(today, 1).rooms.find((room) => room.id === 1)?.busy.length, 1);
  advance(1); // 09:45
  assert.equal(store.getBooking(booking.id).status, 'NO_SHOW');
  assert.equal(store.getAvailability(today, 1).rooms.find((room) => room.id === 1)?.busy.length, 0);
});

test('staff schedule shows codes, contacts and rental blocks; the list searches, filters and paginates', () => {
  const clock = { value: new Date(at('10:10')) };
  const store = createRoomBookingStore({ now: () => clock.value, rooms: fixtureRooms(), seed: createFixtureSeed(clock.value) });
  const schedule = store.getSchedule(today, 1);
  const p01 = schedule.rooms.find((room) => room.code === 'P01');
  assert.equal(p01?.blocks[0].bookingCode, 'DP001');
  assert.equal(p01?.blocks[0].contactName, 'Nguyễn Minh Anh');
  assert.deepEqual(schedule.rooms.find((room) => room.code === 'P02')?.blocks.map((block) => block.status), ['IN_USE']);
  assert.deepEqual(schedule.rooms.find((room) => room.code === 'P04')?.blocks.map((block) => block.status), ['AWAITING_READY']);
  assert.ok(schedule.contacts.some((item) => item.bookingCode === 'DP001' && item.phone === '090 123 4567'));
  assert.ok(schedule.contacts.every((item) => item.bookingCode !== 'DP015')); // checked-in guests are no longer awaited

  const all = store.listBookings(emptyRoomBookingCriteria);
  assert.equal(all.pagination.total, 16);
  assert.equal(all.items.length, 10);
  assert.equal(store.listBookings({ ...emptyRoomBookingCriteria, page: 2 }).items.length, 6);
  assert.deepEqual(store.listBookings({ ...emptyRoomBookingCriteria, search: 'nguyen minh anh' }).items.map((item) => item.code).sort(), ['DP001', 'DP012']);
  assert.deepEqual(store.listBookings({ ...emptyRoomBookingCriteria, search: '0901234567' }).items.length, 2);
  assert.deepEqual(store.listBookings({ ...emptyRoomBookingCriteria, status: 'CANCELLED', sort: 'code-asc' }).items.map((item) => item.code), ['DP003', 'DP007', 'DP013']);
  assert.ok(store.listBookings({ ...emptyRoomBookingCriteria, roomId: 5, pageSize: 50 }).items.every((item) => item.room.code === 'P05'));
  assert.equal(store.listBookings({ ...emptyRoomBookingCriteria, page: 99 }).pagination.page, 2);
});

test('the fixture policy keeps every temporary business value in one object', () => {
  assert.deepEqual(
    [roomBookingFixturePolicy.bookingHorizonDays, roomBookingFixturePolicy.guestCancelDeadlineMinutes, roomBookingFixturePolicy.holdExpiryMinutes, roomBookingFixturePolicy.otpValidityMinutes, roomBookingFixturePolicy.otpMaxAttempts],
    [7, 360, 45, 10, 5],
  );
});
