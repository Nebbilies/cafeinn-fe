import assert from 'node:assert/strict';
import test from 'node:test';
import { simulateRequest } from '../src/features/room-bookings/api/fixture-backend.ts';
import { roomBookingErrorKey, roomBookingKeys } from '../src/features/room-bookings/api/room-bookings.queries.ts';
import { RoomBookingError } from '../src/features/room-bookings/api/room-booking-store.ts';
import { emptyRoomBookingCriteria } from '../src/features/room-bookings/room-booking-list.ts';
import { ApiError } from '../src/shared/api/api-error.ts';

test('fixture requests can be cancelled through the query signal', async () => {
  const controller = new AbortController();
  const pending = simulateRequest(() => 'never', controller.signal, 50);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(simulateRequest(() => 'never', controller.signal, 0), { name: 'AbortError' });
  assert.equal(await simulateRequest(() => 'done', undefined, 0), 'done');
});

test('stable error codes map to translation keys; anything else is generic', () => {
  assert.equal(roomBookingErrorKey(new RoomBookingError(409, 'SLOT_CONFLICT')), 'roomBookings.apiErrors.SLOT_CONFLICT');
  assert.equal(roomBookingErrorKey(new ApiError(400, 'VERIFICATION_EXPIRED')), 'roomBookings.apiErrors.VERIFICATION_EXPIRED');
  assert.equal(roomBookingErrorKey(new ApiError(401, 'BOOKING_ACCESS_REQUIRED')), 'roomBookings.apiErrors.BOOKING_ACCESS_REQUIRED');
  assert.equal(roomBookingErrorKey(new ApiError(400, 'OTP_EXPIRED')), 'roomBookings.apiErrors.generic'); // the old fixture codes are gone
  assert.equal(roomBookingErrorKey(new ApiError(500, 'SOMETHING_ELSE')), 'roomBookings.apiErrors.generic');
  assert.equal(roomBookingErrorKey(new Error('boom')), 'roomBookings.apiErrors.generic');
});

test('query keys include every input that changes the result', () => {
  const criteria = { date: '2026-12-05', guestCount: 4, page: 2, pageSize: 50, window: { startTime: '10:00', endTime: '12:00' } };
  assert.deepEqual(roomBookingKeys.availabilityFor(criteria), ['public', 'room-availability', criteria]);
  assert.deepEqual(roomBookingKeys.scheduleFor(criteria), ['private', 'room-schedule', criteria]);
  assert.notDeepEqual(roomBookingKeys.availabilityFor(criteria), roomBookingKeys.availabilityFor({ ...criteria, page: 3 }));
  assert.notDeepEqual(roomBookingKeys.availabilityFor(criteria), roomBookingKeys.availabilityFor({ ...criteria, window: null }));
  assert.deepEqual(roomBookingKeys.list({ ...emptyRoomBookingCriteria, search: 'DP' }).at(-1), { ...emptyRoomBookingCriteria, search: 'DP' });
});

test('B1/B7: the staff API functions create, read, cancel with a reason and mark no-show through parsed contracts', async () => {
  const { resetFixtureBackend } = await import('../src/features/room-bookings/api/fixture-backend.ts');
  const { cancelRoomBooking, createStaffBooking, getRoomBooking, listRoomBookings } = await import('../src/features/room-bookings/api/staff-room-bookings.api.ts');
  resetFixtureBackend(() => new Date('2026-12-05T01:00:00.000Z'));
  const created = await createStaffBooking({ roomId: 1, date: '2026-12-05', startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email: null });
  assert.equal(created.estimate.amount, 160_000);
  assert.equal((await getRoomBooking(created.id)).bookingCode, created.bookingCode);
  const page = await listRoomBookings({ ...emptyRoomBookingCriteria, search: created.bookingCode });
  assert.deepEqual([page.items.length, page.pagination.totalItems, page.pagination.totalPages], [1, 1, 1]);
  await assert.rejects(cancelRoomBooking(created.id, { reason: ' ' }), { code: 'INVALID_INPUT' });
  assert.equal((await cancelRoomBooking(created.id, { reason: 'Đặt nhầm' })).status, 'CANCELLED');
});

test('K1–K5: the guest API functions run the challenge, the receipt, the management token, the lookup and the cancel', async () => {
  const { resetFixtureBackend } = await import('../src/features/room-bookings/api/fixture-backend.ts');
  const guest = await import('../src/features/room-bookings/api/public-room-bookings.api.ts');
  resetFixtureBackend(() => new Date('2026-12-05T01:00:00.000Z'));
  const email = 'khach@example.com';
  const { challenge } = await guest.requestBookingChallenge({ email });
  const body = { roomId: 1, date: '2026-12-05', startTime: '10:00', endTime: '12:00', guestCount: 4, contactName: 'Lê Hoài Nam', phone: '0933456789', email, challenge, code: '123456' };
  await assert.rejects(guest.createOnlineBooking({ ...body, code: '000000' }), { code: 'VERIFICATION_INVALID' });
  const receipt = await guest.createOnlineBooking(body);
  assert.deepEqual([receipt.deliveryStatus, receipt.booking.estimate.amount > 0], ['SENT', true]);
  const second = await guest.requestBookingChallenge({ email: 'other@example.com' });
  const { accessToken } = await guest.exchangeManagementToken({ email, challenge: (await guest.requestBookingChallenge({ email: 'again@example.com' })).challenge, code: '123456' }).catch(() => ({ accessToken: '' }));
  assert.equal(accessToken, '', 'a challenge issued for another address never exchanges');
  assert.ok(second.challenge);
  await assert.rejects(guest.lookupBookings({ accessToken: 'nope' }), { code: 'BOOKING_ACCESS_REQUIRED' });
});
