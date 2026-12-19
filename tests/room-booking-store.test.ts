import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'Europe/London';

const { createRoomBookingStore, RoomBookingError } = await import('../src/features/room-bookings/api/room-booking-store.ts');
const { createFixtureSeed, fixtureRooms, roomBookingFixturePolicy } = await import('../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const { emptyRoomBookingCriteria } = await import('../src/features/room-bookings/room-booking-list.ts');
const { roomAvailabilitySchema, roomScheduleSchema } = await import('../src/features/room-bookings/schemas/room-booking.schema.ts');

const today = '2026-12-05';
const at = (time: string, date = today) => toInstant(date, parseTime(time));

function setup(time = '08:00') {
  const clock = { value: new Date(at(time)) };
  const store = createRoomBookingStore({ now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [] } });
  const advance = (minutes: number) => { clock.value = new Date(clock.value.getTime() + minutes * 60_000); };
  return { store, clock, advance };
}

const staffInput = (overrides: Record<string, unknown> = {}) => (
  { roomId: 1, date: today, startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email: null, ...overrides }
) as never as Parameters<ReturnType<typeof setup>['store']['createStaffBooking']>[0];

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

test('rejects room conflicts but accepts adjacent bookings', () => {
  const { store } = setup();
  bookOnline(store);
  rejects(() => bookOnline(store, { start: at('11:30'), end: at('12:30'), phone: '0911111111', email: 'other@example.com' }), 'BOOKING_SLOT_TAKEN');
  const adjacent = bookOnline(store, { start: at('12:00'), end: at('13:00'), phone: '0911111111', email: 'other@example.com' });
  assert.equal(adjacent.booking.code, 'DP002');
});

test('rejects overlapping bookings for the same guest by phone or by email, in any room', () => {
  const { store } = setup();
  bookOnline(store);
  rejects(() => bookOnline(store, { roomId: 2, guestCount: 2, phone: '090.123.4567', email: 'new@example.com' }), 'CUSTOMER_BOOKING_CONFLICT');
  rejects(() => bookOnline(store, { roomId: 2, guestCount: 2, phone: '0999999999', email: 'MINHANH@example.com' }), 'CUSTOMER_BOOKING_CONFLICT');
  assert.equal(bookOnline(store, { roomId: 2, guestCount: 2, phone: '0999999999', email: 'new@example.com' }).booking.room.code, 'P02');
});

test('enforces maintenance, capacity, opening hours, past time and the 7-day horizon with the backend codes (B8)', () => {
  const { store } = setup();
  rejects(() => bookOnline(store, { roomId: 3, guestCount: 2 }), 'ROOM_UNAVAILABLE');
  rejects(() => bookOnline(store, { roomId: 999 }), 'ROOM_NOT_FOUND');
  rejects(() => bookOnline(store, { guestCount: 7 }), 'ROOM_CAPACITY_EXCEEDED');
  rejects(() => bookOnline(store, { start: at('22:30'), end: at('23:30') }), 'INVALID_INPUT');
  rejects(() => bookOnline(store, { start: at('07:00'), end: at('08:30') }), 'INVALID_INPUT'); // starts in the past
  rejects(() => bookOnline(store, { start: at('10:00', '2026-12-12'), end: at('12:00', '2026-12-12') }), 'INVALID_INPUT');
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
  const booking = store.createStaffBooking({ ...staffInput(), email: null });
  assert.equal(booking.channel, 'STAFF_ASSISTED');
  assert.equal(booking.email, null);
  rejects(() => store.createStaffBooking({ ...staffInput({ roomId: 2, startTime: '11:00', endTime: '12:00', guestCount: 2 }), phone: '093 345 6789' }), 'CUSTOMER_BOOKING_CONFLICT');
  rejects(() => store.createStaffBooking({ ...staffInput(), contactName: '', phone: '123' }), 'INVALID_INPUT');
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

test('staff can cancel any held booking with a reason and mark no-show once the hold grace has passed (B7, B11)', () => {
  const { store, advance } = setup('08:00');
  const { booking } = bookOnline(store, { start: at('09:00'), end: at('11:00') });
  assert.deepEqual(store.getBooking(booking.id).allowedActions, ['CANCEL']);
  assert.equal(store.getBooking(booking.id).checkInBlocker, 'TOO_EARLY');
  rejects(() => store.markNoShow(booking.id), 'BOOKING_NOT_CANCELLABLE');
  advance(60);
  assert.deepEqual(store.getBooking(booking.id).allowedActions, ['CHECK_IN', 'CANCEL']); // R3/R4: inside the check-in window; no no-show yet
  rejects(() => store.markNoShow(booking.id), 'BOOKING_NOT_CANCELLABLE');
  advance(45); // 09:45: start + 45 minutes of grace, before the sweep runs
  assert.deepEqual(store.getBooking(booking.id).allowedActions, ['CHECK_IN', 'CANCEL', 'MARK_NO_SHOW']);
  assert.equal(store.markNoShow(booking.id).status, 'NO_SHOW');
  // The rest of the time is free again.
  assert.deepEqual(store.getSchedule({ date: today, guestCount: 1 }).items.find((room) => room.id === 1)?.busyIntervals, []);
  rejects(() => store.cancelAsStaff(booking.id, { reason: 'Khách báo hủy' }), 'BOOKING_NOT_CANCELLABLE');
  const second = store.createStaffBooking(staffInput({ roomId: 2, startTime: '13:00', endTime: '14:00', guestCount: 2, contactName: 'Lan', phone: '0922223333' }));
  assert.equal(store.cancelAsStaff(second.id, { reason: '  Đặt nhầm ' }).status, 'CANCELLED');
  assert.equal(store.cancelAsStaff(second.id, { reason: 'Đặt nhầm' }).status, 'CANCELLED'); // already cancelled: the stored result, no error
});

test('an unattended hold becomes NO_SHOW 45 minutes after its start and frees the room', () => {
  const { store, advance } = setup('08:00');
  const { booking } = bookOnline(store, { start: at('09:00'), end: at('11:00') });
  advance(60 + 44); // 09:44
  assert.equal(store.getBooking(booking.id).status, 'HELD');
  assert.equal(store.getSchedule({ date: today, guestCount: 1 }).items.find((room) => room.id === 1)?.busyIntervals.length, 1);
  advance(1); // 09:45: the grace has run out, the sweep has not yet
  assert.equal(store.getBooking(booking.id).status, 'HELD');
  advance(1); // 09:46: the sweep (every 30 s) has released the room
  assert.equal(store.getBooking(booking.id).status, 'NO_SHOW');
  assert.equal(store.getSchedule({ date: today, guestCount: 1 }).items.find((room) => room.id === 1)?.busyIntervals.length, 0);
});

test('the staff list searches, filters and paginates', () => {
  const clock = { value: new Date(at('10:10')) };
  const store = createRoomBookingStore({ now: () => clock.value, rooms: fixtureRooms(), seed: createFixtureSeed(clock.value) });
  const all = store.listBookings(emptyRoomBookingCriteria);
  assert.deepEqual(all.pagination, { page: 1, pageSize: 10, totalItems: 16, totalPages: 2 });
  assert.equal(all.items.length, 10);
  assert.equal(store.listBookings({ ...emptyRoomBookingCriteria, page: 2 }).items.length, 6);
  assert.deepEqual(store.listBookings({ ...emptyRoomBookingCriteria, search: 'nguyen minh anh' }).items.map((item) => item.bookingCode).sort(), ['DP001', 'DP012']);
  assert.deepEqual(store.listBookings({ ...emptyRoomBookingCriteria, search: '0901234567' }).items.length, 2);
  assert.deepEqual(store.listBookings({ ...emptyRoomBookingCriteria, status: 'CANCELLED', sort: 'code-asc' }).items.map((item) => item.bookingCode), ['DP003', 'DP007', 'DP013']);
  assert.ok(store.listBookings({ ...emptyRoomBookingCriteria, roomId: 5, pageSize: 50 }).items.every((item) => item.roomCode === 'P05'));
  // As on the backend: a page past the end is empty and keeps its number, with the real totals.
  const past = store.listBookings({ ...emptyRoomBookingCriteria, page: 99 });
  assert.deepEqual([past.items, past.pagination.page, past.pagination.totalItems, past.pagination.totalPages], [[], 99, 16, 2]);
  assert.equal(store.listBookings({ ...emptyRoomBookingCriteria, status: 'CANCELLED', search: 'zzzz' }).pagination.totalPages, 0);
});

test('the fixture policy keeps every temporary business value in one object', () => {
  assert.deepEqual(
    [roomBookingFixturePolicy.bookingHorizonDays, roomBookingFixturePolicy.guestCancelDeadlineMinutes, roomBookingFixturePolicy.holdExpiryMinutes, roomBookingFixturePolicy.otpValidityMinutes, roomBookingFixturePolicy.otpMaxAttempts],
    [7, 360, 45, 10, 5],
  );
});

// ── Availability as backend pages (BL-055: V1–V6, M4) ────────────────────────────────────────────────

const roomsAvailability = (store: ReturnType<typeof setup>['store'], overrides: Record<string, unknown> = {}) =>
  store.getAvailability({ date: today, guestCount: 1, ...overrides } as never);
const staffSchedule = (store: ReturnType<typeof setup>['store'], overrides: Record<string, unknown> = {}) =>
  store.getSchedule({ date: today, guestCount: 1, ...overrides } as never);

test('V2: the envelope pages active rooms with the backend keys', () => {
  const { store } = setup();
  const page = roomsAvailability(store, { page: 1, pageSize: 10 });
  assert.doesNotThrow(() => roomAvailabilitySchema.parse(page));
  assert.deepEqual(page.pagination, { page: 1, pageSize: 10, totalItems: 20, totalPages: 2 }); // 24 rooms, 4 in maintenance
  assert.equal(page.items.length, 10);
  assert.ok(page.items.every((room) => room.code !== 'P03' && room.code !== 'P10'));
  assert.deepEqual(roomsAvailability(store, { page: 2, pageSize: 10 }).items.length, 10);
  assert.deepEqual(roomsAvailability(store, { page: 3, pageSize: 10 }).items, []);
  assert.equal(page.timeZone, 'Asia/Ho_Chi_Minh');
  assert.deepEqual([page.opensAt, page.closesAt, page.slotMinutes, page.window], ['07:00', '23:00', 30, null]);
  assert.equal(typeof page.advisoryNote, 'string');
  assert.equal(page.emptyMessage, null);
  assert.deepEqual(page.bookingWindow, { firstDate: today, lastDate: '2026-12-11' });
  const empty = roomsAvailability(store, { guestCount: 200 });
  assert.deepEqual([empty.items, empty.pagination.totalItems, empty.pagination.totalPages, typeof empty.emptyMessage], [[], 0, 0, 'string']);
});

test('V2/V3: a room carries 32 half-hour cells, unavailable for held and in-use stays, and hides contacts from guests', () => {
  const { store } = setup();
  bookOnline(store); // P01 10:00–12:00
  const page = roomsAvailability(store, { guestCount: 5, pageSize: 50 });
  const text = JSON.stringify(page);
  assert.ok(!text.includes('DP001') && !text.includes('Nguyễn') && !text.includes('090') && !text.includes('example.com') && !text.includes('busyIntervals'));
  assert.ok(page.items.every((room) => room.capacity >= 5 && room.slots.length === 32));
  const p01 = page.items.find((room) => room.id === 1)!;
  assert.deepEqual([p01.slots[0].startTime, p01.slots[0].endTime, p01.slots[31].endTime], ['07:00', '07:30', '23:00']);
  assert.deepEqual(p01.slots.slice(6).filter((slot) => !slot.available).map((slot) => slot.startTime), ['10:00', '10:30', '11:00', '11:30']);
  assert.equal(p01.slots[6].startsAt, at('10:00'));
  assert.deepEqual([p01.amenities, p01.roundingMinutes, p01.estimate], ['Bảng viết · Wi-Fi · Điều hòa', 15, null]);
});

test('V3: past cells are unavailable on the guest calendar only; a past date is refused for guests', () => {
  const { store } = setup('08:10');
  const guest = roomsAvailability(store, { pageSize: 50 }).items[0];
  assert.deepEqual(guest.slots.slice(0, 4).map((slot) => slot.available), [false, false, false, true]); // 08:00 has started
  const staff = staffSchedule(store, { pageSize: 50 }).items[0];
  assert.ok(staff.slots.every((slot) => slot.available));
  rejects(() => roomsAvailability(store, { date: '2026-12-04' }), 'INVALID_INPUT');
  assert.doesNotThrow(() => roomScheduleSchema.parse(staffSchedule(store, { date: '2026-12-04' })));
});

test('V4: the estimate appears only with a time range, for every room, from the billing rules', () => {
  const { store } = setup('08:00');
  const page = roomsAvailability(store, { window: { startTime: '10:00', endTime: '11:00' }, pageSize: 50 });
  assert.deepEqual(page.window, { startTime: '10:00', endTime: '11:00', startsAt: at('10:00'), endsAt: at('11:00') });
  assert.deepEqual(page.items.find((room) => room.id === 1)!.estimate, { amount: 80_000, billableMinutes: 60, roundingMinutes: 15, minimumDurationMinutes: 60, estimated: true });
  // 30 minutes is billed as the room minimum (60).
  assert.equal(roomsAvailability(store, { window: { startTime: '10:00', endTime: '10:30' }, pageSize: 50 }).items.find((room) => room.id === 1)!.estimate!.billableMinutes, 60);
  assert.ok(roomsAvailability(store, { pageSize: 50 }).items.every((room) => room.estimate === null));
});

test('V1: a window is on the grid and inside opening hours; guests cannot start in the past', () => {
  const { store } = setup('09:00');
  for (const bad of [{ startTime: '10:15', endTime: '11:00' }, { startTime: '11:00', endTime: '10:00' }, { startTime: '06:30', endTime: '08:00' }, { startTime: '22:00', endTime: '23:30' }]) {
    rejects(() => roomsAvailability(store, { window: bad }), 'INVALID_INPUT');
  }
  rejects(() => roomsAvailability(store, { window: { startTime: '08:00', endTime: '10:00' } }), 'INVALID_INPUT'); // starts before now
  assert.doesNotThrow(() => staffSchedule(store, { window: { startTime: '08:00', endTime: '10:00' } })); // staff review the past
  for (const bad of [{ page: 0 }, { pageSize: 51 }, { guestCount: 0 }, { guestCount: 256 }, { date: 'tomorrow' }]) rejects(() => roomsAvailability(store, bad), 'INVALID_INPUT');
});

test('V5/V6: the staff calendar lists busy intervals with their status, code and contact; a booked rental appears once', () => {
  const clock = { value: new Date(at('10:10')) };
  const store = createRoomBookingStore({ now: () => clock.value, rooms: fixtureRooms(), seed: createFixtureSeed(clock.value) });
  const schedule = staffSchedule(store, { pageSize: 50 });
  const intervals = (code: string) => schedule.items.find((room) => room.code === code)!.busyIntervals;
  assert.deepEqual([intervals('P01')[0].bookingCode, intervals('P01')[0].contactName, intervals('P01')[0].phone, intervals('P01')[0].status, intervals('P01')[0].kind], ['DP001', 'Nguyễn Minh Anh', '090 123 4567', 'HELD', 'BOOKING']);
  assert.deepEqual(intervals('P02').map((item) => [item.kind, item.status]), [['RENTAL', 'IN_USE']]);
  assert.deepEqual(intervals('P04').map((item) => item.status), ['AWAITING_READY']); // fixture only
  assert.ok(schedule.items.flatMap((room) => room.busyIntervals).every((item) => item.kind !== 'BOOKING' || item.bookingId !== undefined));
});

// ── Staff bookings in the backend's shape (BL-056: B2, B4, B6–B8, B10, B13, B14) ─────────────────────

const { createdRoomBookingSchema, roomBookingPageSchema, roomBookingSchema } = await import('../src/features/room-bookings/schemas/room-booking.schema.ts');

test('B2/B4: a staff booking has the flat backend shape, a derived code and no price; the create answer adds the estimate', () => {
  const { store } = setup();
  const created = store.createStaffBooking(staffInput());
  assert.doesNotThrow(() => createdRoomBookingSchema.parse(created));
  assert.deepEqual([created.bookingCode, created.roomId, created.roomCode, created.roomName, created.status, created.channel], ['DP001', 1, 'P01', 'Phòng Mộc', 'HELD', 'STAFF_ASSISTED']);
  assert.deepEqual([created.expectedCheckinAt, created.expectedCheckoutAt, created.createdAt], [at('10:00'), at('12:00'), at('08:00')]);
  assert.deepEqual(created.estimate, { amount: 160_000, billableMinutes: 120, roundingMinutes: 15, minimumDurationMinutes: 60, estimated: true });
  assert.match(created.estimateNote, /final price is locked/);
  const detail = store.getBooking(created.id);
  assert.doesNotThrow(() => roomBookingSchema.parse(detail));
  assert.ok(!('estimate' in detail) && !('estimatedAmount' in detail) && !('hourlyRate' in detail));
  assert.deepEqual(detail.allowedActions, ['CANCEL']); // B3: only what the server accepts now
  assert.doesNotThrow(() => roomBookingPageSchema.parse(store.listBookings({ page: 1, pageSize: 10, search: '', status: null, roomId: null, sort: 'start-desc' })));
});

test('B6: staff may record a stay that already started; an online guest may not', () => {
  const { store } = setup('11:00');
  assert.equal(store.createStaffBooking(staffInput({ startTime: '10:00', endTime: '12:00' })).status, 'HELD');
  rejects(() => bookOnline(store, { roomId: 2, guestCount: 2, start: at('10:00'), end: at('12:00') }), 'INVALID_INPUT');
  // Even an earlier day: the backend gives staff no booking window.
  assert.equal(store.createStaffBooking(staffInput({ roomId: 2, guestCount: 2, date: '2026-12-04', phone: '0911111111' })).status, 'HELD');
});

test('B6/B8: the staff request is checked against the grid and opening hours, then room, capacity and conflicts, with the backend codes', () => {
  const { store } = setup();
  for (const bad of [{ startTime: '10:15' }, { endTime: '09:00' }, { startTime: '06:30' }, { endTime: '23:30' }, { startTime: 'abc' }, { date: '05/12/2026' }]) {
    rejects(() => store.createStaffBooking(staffInput(bad)), 'INVALID_INPUT');
  }
  rejects(() => store.createStaffBooking(staffInput({ roomId: 999 })), 'ROOM_NOT_FOUND');
  rejects(() => store.createStaffBooking(staffInput({ roomId: 3, guestCount: 2 })), 'ROOM_UNAVAILABLE');
  rejects(() => store.createStaffBooking(staffInput({ guestCount: 7 })), 'ROOM_CAPACITY_EXCEEDED');
  store.createStaffBooking(staffInput());
  rejects(() => store.createStaffBooking(staffInput({ startTime: '11:00', endTime: '13:00', phone: '0911111111' })), 'BOOKING_SLOT_TAKEN');
});

test('B10: a booking shorter than the room minimum is allowed and its estimate uses the minimum', () => {
  const { store } = setup();
  const created = store.createStaffBooking(staffInput({ startTime: '10:00', endTime: '10:30' }));
  assert.deepEqual([created.estimate.billableMinutes, created.estimate.amount], [60, 80_000]);
});

test('B7: cancelling needs a reason of 1 to 255 characters and stores it', () => {
  const { store } = setup();
  const { id } = store.createStaffBooking(staffInput());
  for (const reason of ['', '   ', 'a'.repeat(256), undefined as never]) rejects(() => store.cancelAsStaff(id, { reason }), 'INVALID_INPUT');
  assert.equal(store.getBooking(id).status, 'HELD');
  assert.equal(store.cancelAsStaff(id, { reason: ' Khách báo hủy ' }).status, 'CANCELLED');
  rejects(() => store.cancelAsStaff(999, { reason: 'x' }), 'BOOKING_NOT_FOUND');
});

test('B13/B14: the list request is validated like the backend and the sort decides the order', () => {
  const clock = { value: new Date(at('10:10')) };
  const store = createRoomBookingStore({ now: () => clock.value, rooms: fixtureRooms(), seed: createFixtureSeed(clock.value) });
  const criteria = { ...emptyRoomBookingCriteria };
  for (const bad of [{ page: 0 }, { pageSize: 51 }, { pageSize: 0 }, { sort: 'start' }, { status: 'DONE' }, { search: 'a'.repeat(101) }, { roomId: 0 }]) {
    rejects(() => store.listBookings({ ...criteria, ...bad } as never), 'INVALID_INPUT');
  }
  assert.doesNotThrow(() => store.listBookings({ ...criteria, search: ` ${'a'.repeat(100)} ` })); // the limit counts the trimmed text
  const starts = (sort: string) => store.listBookings({ ...criteria, sort, pageSize: 50 } as never).items.map((item) => Date.parse(item.expectedCheckinAt));
  assert.deepEqual(starts('start-asc'), [...starts('start-asc')].sort((a, b) => a - b));
  assert.deepEqual(starts('start-desc'), [...starts('start-asc')].reverse());
});
