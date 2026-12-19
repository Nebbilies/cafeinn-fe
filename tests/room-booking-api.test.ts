import assert from 'node:assert/strict';
import test from 'node:test';
import { simulateRequest } from '../src/features/room-bookings/api/fixture-backend.ts';
import { remainingAttempts, roomBookingErrorKey, roomBookingKeys } from '../src/features/room-bookings/api/room-bookings.queries.ts';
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
  assert.equal(roomBookingErrorKey(new ApiError(400, 'OTP_EXPIRED')), 'roomBookings.apiErrors.OTP_EXPIRED');
  assert.equal(roomBookingErrorKey(new ApiError(500, 'SOMETHING_ELSE')), 'roomBookings.apiErrors.generic');
  assert.equal(roomBookingErrorKey(new Error('boom')), 'roomBookings.apiErrors.generic');
  assert.equal(remainingAttempts(new RoomBookingError(400, 'OTP_INVALID', { remainingAttempts: 3 })), 3);
  assert.equal(remainingAttempts(new ApiError(400, 'OTP_INVALID')), null);
});

test('query keys include every input that changes the result', () => {
  const criteria = { date: '2026-12-05', guestCount: 4, page: 2, pageSize: 50, window: { startTime: '10:00', endTime: '12:00' } };
  assert.deepEqual(roomBookingKeys.availabilityFor(criteria), ['public', 'room-availability', criteria]);
  assert.deepEqual(roomBookingKeys.scheduleFor(criteria), ['private', 'room-schedule', criteria]);
  assert.notDeepEqual(roomBookingKeys.availabilityFor(criteria), roomBookingKeys.availabilityFor({ ...criteria, page: 3 }));
  assert.notDeepEqual(roomBookingKeys.availabilityFor(criteria), roomBookingKeys.availabilityFor({ ...criteria, window: null }));
  assert.deepEqual(roomBookingKeys.list({ ...emptyRoomBookingCriteria, search: 'DP' }).at(-1), { ...emptyRoomBookingCriteria, search: 'DP' });
});
