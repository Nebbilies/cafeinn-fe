import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import test from 'node:test';

const {
  bookingDialogButtons, bookingStatusKey, checkInBlockerKey, moveReasonKey, readyBlockerKey, rentalStatusKey,
} = await import('../src/features/room-bookings/rental-view.ts');
const {
  checkInBlockerSchema, moveTargetReasonSchema, readyBlockerSchema,
} = await import('../src/features/room-bookings/schemas/room-rental.schema.ts');
const { apiErrorKey, rentalDataErrorCodes } = await import('../src/features/room-bookings/api/room-bookings.queries.ts');

type Tree = { [key: string]: string | Tree };
const load = (locale: string): Tree => JSON.parse(readFileSync(new URL(`../src/shared/i18n/locales/${locale}/common.json`, import.meta.url), 'utf8'));
const vi = load('vi');
const en = load('en');

/** Leaf keys with i18next plural suffixes folded, since Vietnamese has no plural forms. */
function leafKeys(tree: Tree, prefix = ''): Set<string> {
  const keys = new Set<string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}${key.replace(/_(zero|one|two|few|many|other)$/, '')}`;
    if (typeof value === 'string') keys.add(path);
    else for (const child of leafKeys(value, `${path}.`)) keys.add(child);
  }
  return keys;
}

function has(tree: Tree, key: string) {
  let node: string | Tree | undefined = tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] ?? node[`${part}_other`] : undefined;
  return typeof node === 'string';
}

test('Vietnamese and English define the same roomBookings keys', () => {
  const viKeys = leafKeys(vi.roomBookings as Tree, 'roomBookings.');
  const enKeys = leafKeys(en.roomBookings as Tree, 'roomBookings.');
  assert.deepEqual([...viKeys].filter((key) => !enKeys.has(key)), []);
  assert.deepEqual([...enKeys].filter((key) => !viKeys.has(key)), []);
});

test('every key the rental view model and error mapping return exists in both languages', () => {
  const keys = [
    ...checkInBlockerSchema.options.map(checkInBlockerKey),
    ...readyBlockerSchema.options.map(readyBlockerKey),
    ...moveTargetReasonSchema.options.map(moveReasonKey),
    ...['IN_USE', 'COMPLETED', 'CHECKED_OUT_UNPAID', 'CHECKED_OUT_PAID', 'MOVED'].map((status) => `roomBookings.rental.status.${status}`),
    'roomBookings.status.CHECKED_OUT',
    ...[...rentalDataErrorCodes, 'RENTAL_NOT_FOUND', 'INVALID_EXTENSION', 'ROOM_NOT_READY_TO_CONFIRM', 'CHECKOUT_FAILED', 'SHIFT_NOT_OPEN'].map(apiErrorKey),
  ];
  for (const key of keys) {
    assert.ok(has(vi, key), `vi is missing ${key}`);
    assert.ok(has(en, key), `en is missing ${key}`);
  }
  // Keys produced at runtime by the helpers resolve too.
  assert.ok(has(vi, bookingStatusKey({ status: 'HELD', rental: null } as never)));
  assert.ok(has(vi, rentalStatusKey({ status: 'IN_USE' } as never)));
  assert.deepEqual(bookingDialogButtons({ allowedActions: [], checkInBlocker: null } as never), []);
});

test('every literal roomBookings key used in the feature components resolves to a text in both languages', () => {
  const dir = new URL('../src/features/room-bookings/components/', import.meta.url);
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((file) => file.endsWith('.tsx'));
  const used = new Set<string>();
  for (const file of files) {
    for (const match of readFileSync(new URL(file.split(sep).join('/'), dir), 'utf8').matchAll(/\bt\('(roomBookings\.[\w.-]+)'/g)) used.add(match[1]);
  }
  assert.ok(used.size > 50);
  assert.deepEqual([...used].filter((key) => !has(vi, key)), [], 'missing or not a text in vi');
  assert.deepEqual([...used].filter((key) => !has(en, key)), [], 'missing or not a text in en');
});

test('study rooms: vi and en define the same keys and every sort, status and error code has a text', async () => {
  const { studyRoomSorts, sortLabelKey, studyRoomSortOptions } = await import('../src/features/study-rooms/study-room-list.ts');
  const viKeys = leafKeys(vi.studyRooms as Tree, 'studyRooms.');
  const enKeys = leafKeys(en.studyRooms as Tree, 'studyRooms.');
  assert.deepEqual([...viKeys].filter((key) => !enKeys.has(key)), []);
  assert.deepEqual([...enKeys].filter((key) => !viKeys.has(key)), []);
  for (const tree of [vi, en]) {
    for (const sort of studyRoomSortOptions(false)) assert.ok(has(tree, `studyRooms.sortOptions.${sortLabelKey(sort)}`), sort);
    assert.ok(studyRoomSorts.length >= studyRoomSortOptions(false).length);
    for (const status of ['ACTIVE', 'MAINTENANCE']) assert.ok(has(tree, `studyRooms.status.${status}`), status);
    for (const code of ['generic', 'ROOM_CODE_EXISTS', 'ROOM_NOT_FOUND', 'ROOM_IN_USE', 'ROOM_HAS_FUTURE_BOOKING', 'ROOM_HAS_OUTSTANDING_CHARGE', 'ROOM_HAS_RENTAL_HISTORY', 'INVALID_INPUT', 'FORBIDDEN', 'RATE_LIMITED',
      'ROOM_ALREADY_IN_MAINTENANCE', 'ROOM_NOT_IN_MAINTENANCE', 'ROOM_MAINTENANCE_PLAN_CHANGED', 'BOOKING_NOT_RESOLVABLE', 'ROOM_CAPACITY_EXCEEDED', 'BOOKING_SLOT_TAKEN', 'ROOM_UNAVAILABLE', 'BOOKING_POLICY_INVALID']) {
      assert.ok(has(tree, `studyRooms.apiErrors.${code}`), code);
    }
    for (const reason of ['RENTAL_ACTIVE', 'CHOICE_MISSING', 'TARGET_MISSING', 'REASON_MISSING', 'REASON_TOO_LONG']) assert.ok(has(tree, `studyRooms.maintenance.blocked.${reason}`), reason);
    for (const key of ['enter', 'title', 'intro', 'transfer', 'cancel', 'targetRoom', 'reason', 'confirm', 'done', 'callTitle', 'wasCancelled', 'wasMoved', 'quickReasons.broken', 'quickReasons.repair']) assert.ok(has(tree, `studyRooms.maintenance.${key}`), key);
    for (const field of ['code', 'name', 'capacity', 'hourlyRate', 'minimumDuration', 'amenities']) assert.ok(has(tree, `studyRooms.fields.${field}`), field);
    for (const error of ['codeRequired', 'codeTooLong', 'nameRequired', 'nameTooLong', 'capacityInvalid', 'hourlyRateInvalid', 'minimumDurationInvalid', 'amenitiesTooLong']) {
      assert.ok(has(tree, `studyRooms.errors.${error}`), error);
    }
  }
});

test('B7–B10: booking error codes follow the backend, the cancel reason and the short-booking notice have texts in both languages', () => {
  for (const code of ['BOOKING_SLOT_TAKEN', 'CUSTOMER_BOOKING_CONFLICT', 'ROOM_CAPACITY_EXCEEDED', 'ROOM_NOT_FOUND', 'ROOM_UNAVAILABLE', 'BOOKING_CONFLICT', 'BOOKING_NOT_FOUND', 'BOOKING_NOT_CANCELLABLE', 'INVALID_INPUT']) {
    assert.equal(apiErrorKey(code), `roomBookings.apiErrors.${code}`);
    for (const tree of [vi, en]) assert.ok(has(tree, `roomBookings.apiErrors.${code}`), code);
  }
  // Gone from the bookings flow (the rental flow keeps SLOT_CONFLICT and its own codes).
  for (const code of ['GUEST_OVERLAP', 'BELOW_MINIMUM_DURATION']) {
    assert.equal(apiErrorKey(code), 'roomBookings.apiErrors.generic');
    for (const tree of [vi, en]) assert.ok(!has(tree, `roomBookings.apiErrors.${code}`), code);
  }
  for (const key of ['roomBookings.cancel.reason', 'roomBookings.cancel.quickReasons.customerCancelled', 'roomBookings.cancel.quickReasons.bookedByMistake', 'roomBookings.bookedEstimateToast', 'roomBookings.belowMinimumNotice', 'roomBookings.grid.pages']) {
    for (const tree of [vi, en]) assert.ok(has(tree, key), key);
  }
  assert.equal((vi.roomBookings as Tree).cancel && ((vi.roomBookings as Tree).cancel as Tree).quickReasons && (((vi.roomBookings as Tree).cancel as Tree).quickReasons as Tree).customerCancelled, 'Khách báo hủy');
  assert.equal((((vi.roomBookings as Tree).cancel as Tree).quickReasons as Tree).bookedByMistake, 'Đặt nhầm');
});

test('K1–K8: the guest verification codes, the resend countdown and the policy notice have texts in both languages', () => {
  for (const code of ['VERIFICATION_INVALID', 'VERIFICATION_EXPIRED', 'BOOKING_ACCESS_REQUIRED', 'RATE_LIMITED', 'ORIGIN_REJECTED', 'ROOM_BOOKING_VERIFICATION_UNAVAILABLE', 'EMAIL_SEND_FAILED']) {
    assert.equal(apiErrorKey(code), `roomBookings.apiErrors.${code}`);
    for (const tree of [vi, en]) assert.ok(has(tree, `roomBookings.apiErrors.${code}`), code);
  }
  for (const code of ['OTP_INVALID', 'OTP_EXPIRED', 'OTP_ATTEMPTS_EXCEEDED', 'LOOKUP_EXPIRED', 'remainingAttempts']) {
    for (const tree of [vi, en]) assert.ok(!has(tree, `roomBookings.apiErrors.${code}`) && !has(tree, `roomBookings.apiErrors.${code}_one`), code);
  }
  for (const key of ['roomBookings.verify.conditions', 'roomBookings.verify.resendIn', 'roomBookings.fields.cancelBy']) for (const tree of [vi, en]) assert.ok(has(tree, key), key);
});

test('live rental texts exist in both languages, and the old "check-in not available" note is gone', () => {
  const keys = [
    'roomBookings.rental.buttons.checkOutLive', 'roomBookings.rental.checkout.confirmLive', 'roomBookings.rental.shiftClosedLive',
    'roomBookings.rental.unknownOutcome', 'roomBookings.rental.reason.label', 'roomBookings.rental.reason.placeholder',
  ];
  for (const tree of [vi, en]) {
    for (const key of keys) assert.ok(has(tree, key), key);
    assert.ok(!has(tree, 'roomBookings.staff.checkInUnavailable'));
  }
  const text = (key: string) => key.split('.').reduce<string | Tree>((node, part) => (node as Tree)[part], vi);
  assert.equal(text('roomBookings.rental.buttons.checkOutLive'), 'Trả phòng');
  assert.equal(text('roomBookings.rental.checkout.confirmLive'), 'Xác nhận trả phòng');
});
