import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const {
  bookingDialogButtons, bookingStatusKey, checkInBlockerKey, comingSoonKey, moveReasonKey, readyBlockerKey, rentalStatusKey,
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
    comingSoonKey,
    ...checkInBlockerSchema.options.map(checkInBlockerKey),
    ...readyBlockerSchema.options.map(readyBlockerKey),
    ...moveTargetReasonSchema.options.map(moveReasonKey),
    ...['IN_USE', 'COMPLETED', 'CHECKED_OUT_UNPAID', 'CHECKED_OUT_PAID', 'MOVED'].map((status) => `roomBookings.rental.status.${status}`),
    'roomBookings.status.CHECKED_OUT',
    ...[...rentalDataErrorCodes, 'RENTAL_NOT_FOUND', 'INVALID_EXTENSION', 'ROOM_NOT_READY_TO_CONFIRM', 'CHECKOUT_FAILED'].map(apiErrorKey),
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
