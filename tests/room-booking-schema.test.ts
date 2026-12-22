import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bookingLookupSchema, guestBookingSchema, lookupEmailSchema, normalizePhone, onlineBookingResultSchema, validateBookingContact, verificationCodeSchema,
} from '../src/features/room-bookings/schemas/room-booking.schema.ts';

const filled = { contactName: '  Nguyễn Minh Anh ', phone: '090 123.4567', email: ' minhanh@example.com ', guestCount: 4 };

test('online contact requires name, a Vietnamese phone and an email', () => {
  const { data, errors } = validateBookingContact(filled, { channel: 'ONLINE', maxGuests: 6 });
  assert.deepEqual(errors, {});
  assert.deepEqual(data, { contactName: 'Nguyễn Minh Anh', phone: '090 123.4567', email: 'minhanh@example.com', guestCount: 4 });
  assert.equal(normalizePhone(data!.phone), '0901234567');
  assert.deepEqual(validateBookingContact({ contactName: '', phone: '', email: '', guestCount: '' }, { channel: 'ONLINE', maxGuests: 6 }).errors, {
    contactName: 'roomBookings.errors.nameRequired',
    phone: 'roomBookings.errors.phoneRequired',
    email: 'roomBookings.errors.emailRequired',
    guestCount: 'roomBookings.errors.guestCount',
  });
  const invalid = validateBookingContact({ ...filled, phone: '12345', email: 'not-an-email', contactName: 'a'.repeat(101), guestCount: 7 }, { channel: 'ONLINE', maxGuests: 6 });
  assert.deepEqual(invalid.errors, {
    contactName: 'roomBookings.errors.nameTooLong',
    phone: 'roomBookings.errors.phoneInvalid',
    email: 'roomBookings.errors.emailInvalid',
    guestCount: 'roomBookings.errors.guestCount',
  });
  assert.equal(validateBookingContact({ ...filled, phone: '1901234567' }, { channel: 'ONLINE', maxGuests: 6 }).errors.phone, 'roomBookings.errors.phoneInvalid');
});

test('staff-assisted contact makes email optional but still checks its format', () => {
  assert.equal(validateBookingContact({ ...filled, email: '  ' }, { channel: 'STAFF_ASSISTED', maxGuests: 6 }).data?.email, null);
  assert.equal(validateBookingContact({ ...filled, email: 'bad' }, { channel: 'STAFF_ASSISTED', maxGuests: 6 }).errors.email, 'roomBookings.errors.emailInvalid');
  assert.equal(validateBookingContact({ ...filled, guestCount: '3' }, { channel: 'STAFF_ASSISTED', maxGuests: 6 }).data?.guestCount, 3);
});

test('verification codes are six digits and lookup emails are required', () => {
  assert.equal(verificationCodeSchema.safeParse(' 123456 ').success, true);
  assert.equal(verificationCodeSchema.safeParse('12345').success, false);
  assert.equal(verificationCodeSchema.safeParse('12a456').success, false);
  assert.equal(lookupEmailSchema.safeParse('').error?.issues[0].message, 'roomBookings.errors.emailRequired');
  assert.equal(lookupEmailSchema.safeParse('x@').error?.issues[0].message, 'roomBookings.errors.emailInvalid');
});

// N7: the backend's guest views carry the staff check-in fields, always null; the fixture omits them.
const guestBooking = {
  bookingCode: 'DP007', roomId: 1, roomCode: 'P01', roomName: 'Phòng Mộc', guestCount: 2, status: 'HELD',
  expectedCheckinAt: '2026-12-22T03:00:00.000Z', expectedCheckoutAt: '2026-12-22T05:00:00.000Z',
  cancellationDeadlineAt: '2026-12-21T21:00:00.000Z', createdAt: '2026-12-20T01:00:00.000Z',
};
const estimate = { amount: 160_000, billableMinutes: 120, roundingMinutes: 15, minimumDurationMinutes: 60, estimated: true };
const onlineBooking = { ...guestBooking, id: 7, channel: 'ONLINE', estimate, estimateNote: 'Advisory.' };

test('guest and online bookings accept the staff check-in fields only as null, or without them', () => {
  const neutral = { checkInBlocker: null, rental: null };
  assert.doesNotThrow(() => guestBookingSchema.parse(guestBooking));
  assert.doesNotThrow(() => guestBookingSchema.parse({ ...guestBooking, ...neutral }));
  assert.doesNotThrow(() => bookingLookupSchema.parse({ email: 'a@example.com', bookings: [{ ...guestBooking, ...neutral }] }));
  assert.doesNotThrow(() => onlineBookingResultSchema.parse({ booking: onlineBooking, deliveryStatus: 'SENT' }));
  assert.doesNotThrow(() => onlineBookingResultSchema.parse({ booking: { ...onlineBooking, ...neutral }, deliveryStatus: 'FAILED' }));
});

test('guest and online bookings still refuse staff data (R19, K6)', () => {
  for (const extra of [
    { checkInBlocker: 'ROOM_OCCUPIED' }, { rental: { id: 3, status: 'IN_USE' } }, { contactName: 'Lan' }, { phone: '0901234567' },
    { email: 'a@example.com' }, { allowedActions: ['CANCEL'] },
  ]) {
    assert.throws(() => guestBookingSchema.parse({ ...guestBooking, ...extra }), JSON.stringify(extra));
    assert.throws(() => onlineBookingResultSchema.parse({ booking: { ...onlineBooking, ...extra }, deliveryStatus: 'SENT' }), JSON.stringify(extra));
  }
  assert.throws(() => guestBookingSchema.parse({ ...guestBooking, id: 7 }));
});
