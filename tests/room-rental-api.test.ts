import assert from 'node:assert/strict';
import test from 'node:test';
import { resetFixtureBackend } from '../src/features/room-bookings/api/fixture-backend.ts';
import { RoomBookingError } from '../src/features/room-bookings/api/room-booking-store.ts';
import {
  apiErrorKey, errorReadyBlockers, errorMoveReason, rentalDataErrorCodes, roomBookingErrorKey,
} from '../src/features/room-bookings/api/room-bookings.queries.ts';
import {
  checkoutPreviewQueryOptions, moveOptionsQueryOptions, rentalDetailRefreshMs, roomRentalKeys, roomRentalQueryOptions,
} from '../src/features/room-bookings/api/room-rentals.queries.ts';
import { getRoomSchedule } from '../src/features/room-bookings/api/staff-room-bookings.api.ts';
import {
  checkInRoomBooking, checkOutRoomRental, confirmRoomReady, extendRoomRental, getCheckoutPreview, getMoveOptions,
  getRoomRental, moveRoomRental, walkInRoomRental,
} from '../src/features/room-bookings/api/staff-room-rentals.api.ts';
import { parseTime, toInstant } from '../src/features/room-bookings/room-schedule.ts';
import { ApiError } from '../src/shared/api/api-error.ts';

const today = '2026-12-05';
const at = (time: string) => toInstant(today, parseTime(time));

test('every rental endpoint resolves to parsed data through the fixture', async () => {
  const clock = { value: new Date(at('10:10')) };
  resetFixtureBackend(() => clock.value);
  const schedule = await getRoomSchedule({ date: today, guestCount: 1, pageSize: 50 });
  const block = (code: string) => schedule.items.find((room) => room.code === code)!.busyIntervals[0];

  const p02 = await getRoomRental(block('P02').rentalId!);
  assert.equal(p02.status, 'IN_USE');
  const checkedIn = await checkInRoomBooking(block('P07').bookingId!, { guestCount: 5 });
  assert.deepEqual([checkedIn.room.code, checkedIn.checkInType], ['P07', 'BOOKED']);
  const walkIn = await walkInRoomRental({ roomId: 8, expectedCheckoutAt: at('11:00'), contactName: 'Khách lẻ Hùng', phone: '0912345678', guestCount: 2 });
  assert.equal(walkIn.checkInType, 'WALK_IN');
  assert.equal((await extendRoomRental(p02.id, { expectedCheckoutAt: at('12:00') })).expectedCheckoutAt, at('12:00'));
  const options = await getMoveOptions(p02.id);
  assert.ok(options.rooms.some((room) => room.code === 'P09' && room.available));
  clock.value = new Date(at('10:20'));
  const { from, to } = await moveRoomRental(p02.id, { roomId: 9 });
  assert.deepEqual([from.endReason, to.room.code], ['MOVED', 'P09']);
  clock.value = new Date(at('10:30'));
  assert.equal((await getCheckoutPreview(to.id)).billableMinutes, 15);
  const out = await checkOutRoomRental(to.id);
  assert.deepEqual([out.status, out.order?.roomCharge], ['CHECKED_OUT', 60_000 + 15_000]); // P02 09:30–10:20 → 60 minutes, then 15 at 60,000/h
  assert.equal((await confirmRoomReady(block('P05').rentalId!)).status, 'COMPLETED');
  await assert.rejects(getRoomRental(999), (error: unknown) => error instanceof RoomBookingError && error.code === 'RENTAL_NOT_FOUND');
});

test('rental reads honour an aborted signal', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(getRoomRental(1, controller.signal), { name: 'AbortError' });
  await assert.rejects(getMoveOptions(1, controller.signal), { name: 'AbortError' });
  await assert.rejects(getCheckoutPreview(1, controller.signal), { name: 'AbortError' });
});

test('rental query keys are private and include the id', () => {
  assert.deepEqual(roomRentalKeys.detail(7), ['private', 'room-rentals', 'detail', 7]);
  assert.deepEqual(roomRentalKeys.moveOptions(7), ['private', 'room-rentals', 'move-options', 7]);
  assert.deepEqual(roomRentalKeys.checkoutPreview(7), ['private', 'room-rentals', 'checkout-preview', 7]);
  assert.deepEqual(roomRentalKeys.all, ['private', 'room-rentals']);
});

test('the checkout preview refreshes every 30 seconds while fetched; move options do not poll', () => {
  assert.equal(checkoutPreviewQueryOptions(7).refetchInterval, 30_000);
  assert.equal(checkoutPreviewQueryOptions(7).gcTime, 0);
  assert.equal(moveOptionsQueryOptions(7).refetchInterval, undefined);
});

test('the rental detail refreshes every 30 seconds only while the rental is in use (overstay comes from the server)', () => {
  const interval = roomRentalQueryOptions(7).refetchInterval;
  assert.equal(typeof interval, 'function');
  const pick = (data: unknown) => (interval as (query: unknown) => unknown)({ state: { data } });
  assert.equal(rentalDetailRefreshMs, 30_000);
  assert.equal(pick({ status: 'IN_USE' }), 30_000);
  assert.equal(pick({ status: 'CHECKED_OUT' }), false);
  assert.equal(pick({ status: 'COMPLETED' }), false);
  assert.equal(pick(undefined), false);
});

test('new rental error codes map to translation keys and carry their details', () => {
  for (const code of ['CHECK_IN_NOT_ALLOWED', 'ROOM_OCCUPIED', 'ROOM_NOT_READY', 'RENTAL_NOT_FOUND', 'RENTAL_NOT_IN_USE', 'INVALID_EXTENSION', 'MOVE_TARGET_UNAVAILABLE', 'ROOM_NOT_READY_TO_CONFIRM', 'CHECKOUT_FAILED', 'SHIFT_NOT_OPEN']) {
    assert.equal(apiErrorKey(code), `roomBookings.apiErrors.${code}`);
  }
  assert.equal(roomBookingErrorKey(new ApiError(409, 'EXTENSION_CONFLICT')), 'roomBookings.apiErrors.generic');
  assert.deepEqual([...rentalDataErrorCodes].sort(), ['CHECK_IN_NOT_ALLOWED', 'MOVE_TARGET_UNAVAILABLE', 'RENTAL_NOT_IN_USE', 'ROOM_NOT_READY', 'ROOM_OCCUPIED', 'SLOT_CONFLICT']);
  assert.equal(errorMoveReason(new RoomBookingError(409, 'MOVE_TARGET_UNAVAILABLE', { reason: 'ROOM_NOT_READY' })), 'ROOM_NOT_READY');
  assert.deepEqual(errorReadyBlockers(new RoomBookingError(409, 'ROOM_NOT_READY_TO_CONFIRM', { readyBlockers: ['ORDER_UNPAID'] })), ['ORDER_UNPAID']);
  assert.equal(errorMoveReason(new Error('boom')), null);
  assert.deepEqual(errorReadyBlockers(new ApiError(409, 'ROOM_NOT_READY_TO_CONFIRM')), []);
});
