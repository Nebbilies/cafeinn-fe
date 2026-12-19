import assert from 'node:assert/strict';
import test from 'node:test';

const {
  roomRentalSchema, moveOptionsSchema, checkoutPreviewSchema, moveResultSchema,
} = await import('../src/features/room-bookings/schemas/room-rental.schema.ts');
const { roomBookingSchema, busyIntervalSchema } = await import('../src/features/room-bookings/schemas/room-booking.schema.ts');

const omit = (value: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

const rental = {
  id: 7,
  room: { id: 2, code: 'P02', name: 'Phòng Sen' },
  booking: { id: 15, code: 'DP015' },
  checkInType: 'BOOKED',
  contactName: 'Nguyễn Lan',
  phone: '092 222 3333',
  guestCount: 3,
  checkedInAt: '2026-12-05T07:00:00.000Z',
  expectedCheckoutAt: '2026-12-05T09:00:00.000Z',
  checkedOutAt: null,
  snapshot: { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 },
  status: 'IN_USE',
  endReason: null,
  movedFromRentalId: null,
  movedToRentalId: null,
  overstay: false,
  estimatedAmount: 160_000,
  billing: null,
  order: null,
  readyBlockers: [],
  allowedActions: ['EXTEND', 'MOVE', 'CHECK_OUT'],
};

const checkedOut = {
  ...rental,
  checkedOutAt: '2026-12-05T09:00:00.000Z',
  status: 'CHECKED_OUT',
  endReason: 'CHECKED_OUT',
  billing: { actualMinutes: 120, billableMinutes: 120, amount: 160_000 },
  order: { id: 3, code: 'DH003', status: 'OPEN', paymentState: 'UNPAID', roomCharge: 160_000, itemsAmount: 0, paidAmount: 0, total: 160_000 },
  readyBlockers: ['ORDER_UNPAID'],
  allowedActions: ['CHECK_OUT'],
};

const booking = {
  id: 15,
  bookingCode: 'DP015',
  roomId: 2,
  roomCode: 'P02',
  roomName: 'Phòng Sen',
  contactName: 'Nguyễn Lan',
  phone: '092 222 3333',
  email: null,
  channel: 'STAFF_ASSISTED',
  guestCount: 3,
  expectedCheckinAt: '2026-12-05T07:00:00.000Z',
  expectedCheckoutAt: '2026-12-05T09:00:00.000Z',
  status: 'HELD',
  createdAt: '2026-12-04T07:00:00.000Z',
  allowedActions: ['CANCEL'],
  checkInBlocker: 'ROOM_NOT_READY',
  rental: null,
};

test('a full room rental parses, in use and checked out', () => {
  assert.deepEqual(roomRentalSchema.parse(rental), rental);
  assert.deepEqual(roomRentalSchema.parse(checkedOut), checkedOut);
  assert.ok(roomRentalSchema.safeParse({ ...rental, booking: null, checkInType: 'WALK_IN' }).success);
});

test('rental contract drift fails parsing', () => {
  assert.equal(roomRentalSchema.safeParse(omit(rental, 'snapshot')).success, false);
  assert.equal(roomRentalSchema.safeParse({ ...rental, status: 'AWAITING_READY' }).success, false);
  assert.equal(roomRentalSchema.safeParse({ ...rental, estimatedAmount: 1.5 }).success, false);
  assert.equal(roomRentalSchema.safeParse({ ...checkedOut, billing: { ...checkedOut.billing, amount: 160_000.5 } }).success, false);
  assert.equal(roomRentalSchema.safeParse({ ...rental, allowedActions: ['REFUND'] }).success, false);
  assert.equal(roomRentalSchema.safeParse({ ...checkedOut, readyBlockers: ['UNKNOWN'] }).success, false);
});

test('move options, checkout preview and move result parse', () => {
  const options = {
    rooms: [
      { id: 8, code: 'P08', name: 'Phòng Tre', capacity: 6, available: true, reason: null },
      { id: 4, code: 'P04', name: 'Phòng Lan', capacity: 4, available: false, reason: 'ROOM_NOT_READY' },
    ],
    currentCharge: 40_000,
  };
  assert.deepEqual(moveOptionsSchema.parse(options), options);
  assert.equal(moveOptionsSchema.safeParse({ ...options, rooms: [{ ...options.rooms[1], reason: 'BUSY' }] }).success, false);
  const preview = { at: '2026-12-05T09:00:00.000Z', actualMinutes: 120, billableMinutes: 120, roomCharge: 160_000, itemsAmount: 0, total: 160_000 };
  assert.deepEqual(checkoutPreviewSchema.parse(preview), preview);
  assert.equal(checkoutPreviewSchema.safeParse({ ...preview, total: 1.5 }).success, false);
  assert.ok(moveResultSchema.safeParse({ from: checkedOut, to: { ...rental, id: 8 } }).success);
});

test('bookings carry the check-in blocker and rental summary as fixture-only optional fields (B2)', () => {
  assert.deepEqual(roomBookingSchema.parse(booking), booking);
  const checkedIn = { ...booking, status: 'CHECKED_IN', allowedActions: [], checkInBlocker: null, rental: { id: 7, status: 'IN_USE' } };
  assert.deepEqual(roomBookingSchema.parse(checkedIn), checkedIn);
  assert.ok(roomBookingSchema.safeParse({ ...booking, allowedActions: ['CHECK_IN', 'CANCEL', 'MARK_NO_SHOW'], checkInBlocker: null }).success);
  // The backend sends neither field yet, so a live booking parses without them.
  assert.ok(roomBookingSchema.safeParse(omit(omit(booking, 'checkInBlocker'), 'rental')).success);
  assert.equal(roomBookingSchema.safeParse(omit(booking, 'bookingCode')).success, false);
  assert.equal(roomBookingSchema.safeParse(omit(booking, 'createdAt')).success, false);
  assert.equal(roomBookingSchema.safeParse({ ...booking, bookingCode: '15' }).success, false);
  assert.equal(roomBookingSchema.safeParse({ ...booking, checkInBlocker: 'LATE' }).success, false);
});

test('busy intervals carry the rental id and the backend statuses', () => {
  const interval = {
    kind: 'RENTAL', status: 'AWAITING_READY', rentalId: 2, startsAt: '2026-12-05T07:00:00.000Z', endsAt: '2026-12-05T09:00:00.000Z',
    contactName: 'Khách lẻ', phone: '090 000 0000',
  };
  assert.deepEqual(busyIntervalSchema.parse(interval), interval);
  assert.equal(busyIntervalSchema.safeParse(omit(interval, 'startsAt')).success, false);
  assert.equal(busyIntervalSchema.safeParse({ ...interval, status: 'CANCELLED' }).success, false);
});
