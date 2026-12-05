import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lookupEmailSchema, normalizePhone, validateBookingContact, verificationCodeSchema,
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
