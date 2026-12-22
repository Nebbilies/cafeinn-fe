import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { resetFixtureBackend } from '../src/features/room-bookings/api/fixture-backend.ts';
import { fromLiveMoveResult, fromLiveRental } from '../src/features/room-bookings/api/room-rentals.adapter.ts';
import { RoomBookingError } from '../src/features/room-bookings/api/room-booking-store.ts';
import {
  apiErrorKey, errorReadyBlockers, errorMoveReason, isUnknownOutcome, rentalDataErrorCodes, rentalRefreshKeys, rentalWriteErrorKey,
  retryOnceAfterNetworkError, roomBookingErrorKey, roomBookingKeys,
} from '../src/features/room-bookings/api/room-bookings.queries.ts';
import {
  checkoutPreviewQueryOptions, moveOptionsQueryOptions, rentalDetailRefreshMs, roomRentalKeys, roomRentalQueryOptions,
} from '../src/features/room-bookings/api/room-rentals.queries.ts';
import { getRoomSchedule } from '../src/features/room-bookings/api/staff-room-bookings.api.ts';
import {
  checkInRoomBooking, checkOutRoomRental, confirmRoomReady, extendRoomRental, getCheckoutPreview, getMoveOptions,
  getRoomRental, moveRoomRental, walkInRoomRental,
  withOptionalReason,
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
  assert.deepEqual([...rentalDataErrorCodes].sort(), ['CHECK_IN_NOT_ALLOWED', 'MOVE_TARGET_UNAVAILABLE', 'RENTAL_NOT_IN_USE', 'RENTAL_TRANSFER_CHANGED', 'ROOM_NOT_READY', 'ROOM_OCCUPIED', 'SLOT_CONFLICT']);
  assert.equal(errorMoveReason(new RoomBookingError(409, 'MOVE_TARGET_UNAVAILABLE', { reason: 'ROOM_NOT_READY' })), 'ROOM_NOT_READY');
  assert.deepEqual(errorReadyBlockers(new RoomBookingError(409, 'ROOM_NOT_READY_TO_CONFIRM', { readyBlockers: ['ORDER_UNPAID'] })), ['ORDER_UNPAID']);
  assert.equal(errorMoveReason(new Error('boom')), null);
  assert.deepEqual(errorReadyBlockers(new ApiError(409, 'ROOM_NOT_READY_TO_CONFIRM')), []);
});

// A rental exactly as the backend serves it: no `paymentState` on the order, instants in UTC with `Z`.
const liveRental = {
  id: 41, room: { id: 2, code: 'P02', name: 'Phòng Gỗ' }, booking: { id: 15, code: 'DP015' }, checkInType: 'BOOKED',
  contactName: 'Nguyễn Lan', phone: '0922223333', guestCount: 3,
  checkedInAt: '2026-12-05T02:30:00.000Z', expectedCheckoutAt: '2026-12-05T04:30:00.000Z', checkedOutAt: '2026-12-05T04:00:00.000Z',
  snapshot: { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 },
  status: 'CHECKED_OUT', endReason: 'CHECKED_OUT', movedFromRentalId: null, movedToRentalId: null, overstay: false,
  estimatedAmount: 120_000, billing: { actualMinutes: 90, billableMinutes: 90, amount: 120_000 },
  order: { id: 3, code: 'DH003', status: 'OPEN', roomCharge: 120_000, itemsAmount: 35_000, paidAmount: 0, total: 155_000 },
  readyBlockers: ['ORDER_UNPAID'], allowedActions: ['CHECK_OUT'],
};

test('N4: the live rental gets its order payment state from the order status, and nothing else changes', () => {
  for (const [status, paymentState] of [['OPEN', 'UNPAID'], ['PAID', 'PAID'], ['CANCELLED', 'CANCELLED']] as const) {
    const rental = fromLiveRental({ ...liveRental, order: { ...liveRental.order, status } });
    assert.equal(rental.order?.paymentState, paymentState);
    assert.deepEqual({ ...rental, order: { ...rental.order, paymentState: undefined } }, { ...liveRental, order: { ...liveRental.order, status, paymentState: undefined } });
  }
  // A payment state the server already sends is kept (a later backend may derive its own).
  assert.equal(fromLiveRental({ ...liveRental, order: { ...liveRental.order, paymentState: 'AWAITING_BANK' } }).order?.paymentState, 'AWAITING_BANK');
  const inUse = fromLiveRental({ ...liveRental, status: 'IN_USE', endReason: null, checkedOutAt: null, billing: null, order: null, readyBlockers: [], allowedActions: ['EXTEND', 'MOVE', 'CHECK_OUT'] });
  assert.equal(inUse.order, null);
  const completed = fromLiveRental({ ...liveRental, status: 'COMPLETED', order: { ...liveRental.order, status: 'PAID', paidAmount: 155_000 }, readyBlockers: [], allowedActions: [] });
  assert.equal(completed.order?.paymentState, 'PAID');
  const moved = { ...liveRental, endReason: 'MOVED', movedToRentalId: 42, readyBlockers: [], allowedActions: ['CONFIRM_READY'] };
  const next = { ...liveRental, id: 42, status: 'IN_USE', endReason: null, checkedOutAt: null, billing: null, movedFromRentalId: 41, readyBlockers: [], allowedActions: ['CHECK_OUT'] };
  const result = fromLiveMoveResult({ from: moved, to: next });
  assert.deepEqual([result.from.order?.paymentState, result.to.order?.paymentState, result.to.movedFromRentalId], ['UNPAID', 'UNPAID', 41]);
  // Contract drift still fails at the boundary.
  assert.throws(() => fromLiveRental({ ...liveRental, order: { ...liveRental.order, status: 'LOCKED' } }));
  assert.throws(() => fromLiveRental({ ...liveRental, status: 'ENDED' }));
});

test('N9: move reasons and ready blockers are read from the live error details, and the fixture error carries the same details', () => {
  const live = (code: string, extra: object) => new ApiError(409, code, { code, message: 'Server text.', ...extra });
  assert.equal(errorMoveReason(live('MOVE_TARGET_UNAVAILABLE', { reason: 'CAPACITY_EXCEEDED' })), 'CAPACITY_EXCEEDED');
  assert.equal(errorMoveReason(live('MOVE_TARGET_UNAVAILABLE', { reason: 'UNKNOWN' })), null);
  assert.deepEqual(errorReadyBlockers(live('ROOM_NOT_READY_TO_CONFIRM', { readyBlockers: ['ORDER_UNPAID', 'ITEMS_PENDING'] })), ['ORDER_UNPAID', 'ITEMS_PENDING']);
  assert.deepEqual(errorReadyBlockers(live('ROOM_NOT_READY_TO_CONFIRM', { readyBlockers: [] })), []);
  assert.deepEqual(new RoomBookingError(409, 'MOVE_TARGET_UNAVAILABLE', { reason: 'ROOM_OCCUPIED' }).details, { reason: 'ROOM_OCCUPIED' });
});

test('new backend codes map to their own texts in both languages', () => {
  const locale = (name: string) => JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${name}/common.json`, import.meta.url), 'utf8'));
  const [vi, en] = [locale('vi'), locale('en')];
  for (const code of ['RENTAL_TRANSFER_CHANGED', 'ROOM_POLICY_INVALID', 'BOOKING_POLICY_INVALID', 'FORBIDDEN']) {
    assert.equal(roomBookingErrorKey(new ApiError(409, code)), `roomBookings.apiErrors.${code}`);
    for (const tree of [vi, en]) assert.equal(typeof tree.roomBookings.apiErrors[code], 'string', code);
  }
});

test('D23: the reason is trimmed and left out when empty', () => {
  assert.deepEqual(withOptionalReason({ roomId: 4, reason: '  Phòng ồn  ' }), { roomId: 4, reason: 'Phòng ồn' });
  assert.deepEqual(withOptionalReason({ roomId: 4, reason: '   ' }), { roomId: 4 });
  assert.deepEqual(withOptionalReason({ expectedCheckoutAt: 'x', reason: '' }), { expectedCheckoutAt: 'x' });
  assert.deepEqual(withOptionalReason({ roomId: 4 }), { roomId: 4 });
});

const parseFailure = z.object({ id: z.number() }).safeParse({}).error!;
const networkFailure = new TypeError('Failed to fetch');

test('D27: a network error, a 2xx answer that fails parsing or a 5xx other than the policy codes is an unknown outcome', () => {
  for (const error of [networkFailure, parseFailure, new SyntaxError('Unexpected token'), new ApiError(500), new ApiError(503, 'SERVICE_UNAVAILABLE')]) {
    assert.equal(isUnknownOutcome(error), true, String(error));
    assert.equal(rentalWriteErrorKey(error), 'roomBookings.rental.unknownOutcome');
  }
  for (const error of [new ApiError(500, 'ROOM_POLICY_INVALID'), new ApiError(500, 'BOOKING_POLICY_INVALID'), new ApiError(409, 'SLOT_CONFLICT'), new ApiError(403, 'FORBIDDEN'), new ApiError(400, 'INVALID_INPUT'), new DOMException('stop', 'AbortError')]) {
    assert.equal(isUnknownOutcome(error), false, String(error));
  }
  assert.equal(rentalWriteErrorKey(new ApiError(500, 'ROOM_POLICY_INVALID')), 'roomBookings.apiErrors.ROOM_POLICY_INVALID');
  assert.equal(rentalWriteErrorKey(new ApiError(409, 'SLOT_CONFLICT')), 'roomBookings.apiErrors.SLOT_CONFLICT');
});

test('N11: checkout and ready retry once, only after a network error', () => {
  assert.equal(retryOnceAfterNetworkError(0, networkFailure), true);
  assert.equal(retryOnceAfterNetworkError(1, networkFailure), false);
  for (const error of [parseFailure, new ApiError(500), new ApiError(409, 'RENTAL_NOT_IN_USE'), new ApiError(503)]) {
    assert.equal(retryOnceAfterNetworkError(0, error), false, String(error));
  }
});

test('N12: the refresh after an unknown outcome names the data to reload and sends nothing', () => {
  assert.deepEqual(rentalRefreshKeys({ rentalId: 7, moveOptions: true }), [
    roomRentalKeys.detail(7), roomRentalKeys.moveOptions(7), roomBookingKeys.schedule, roomBookingKeys.availability, roomBookingKeys.bookings,
  ]);
  assert.deepEqual(rentalRefreshKeys({ rentalId: 7 }), [roomRentalKeys.detail(7), roomBookingKeys.schedule, roomBookingKeys.availability, roomBookingKeys.bookings]);
  // A check-in or walk-in has no rental yet.
  assert.deepEqual(rentalRefreshKeys({}), [roomBookingKeys.schedule, roomBookingKeys.availability, roomBookingKeys.bookings]);
  // Only query keys of reads: nothing that could resend the write.
  assert.ok(rentalRefreshKeys({ rentalId: 1, moveOptions: true }).every((key) => key[0] === 'private' || key[0] === 'public'));
});

test('the unknown-outcome text exists in both languages', () => {
  const locale = (name: string) => JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${name}/common.json`, import.meta.url), 'utf8'));
  for (const tree of [locale('vi'), locale('en')]) assert.equal(typeof tree.roomBookings.rental.unknownOutcome, 'string');
});
