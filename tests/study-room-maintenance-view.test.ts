import assert from 'node:assert/strict';
import test from 'node:test';
import { cancelChoice, choicesAfterReload, maintenanceDraftState, resolutionsOf, transferChoice } from '../src/features/study-rooms/maintenance-view.ts';

const impact = (ids: number[], rentals = 0) => ({
  room: { id: 1, code: 'P01', name: 'Phòng Mộc', status: 'ACTIVE' as const },
  bookings: ids.map((id) => ({ id, contactName: `Khách ${id}`, guestCount: 2, manualContactPhone: null, expectedCheckinAt: '2026-12-05T07:00:00.000Z', expectedCheckoutAt: '2026-12-05T09:00:00.000Z' })),
  rentals: Array.from({ length: rentals }, (_, index) => ({ id: index + 1, contactName: 'Khách thuê', guestCount: 1, checkedInAt: '2026-12-05T01:00:00.000Z', expectedCheckoutAt: '2026-12-05T05:00:00.000Z' })),
});

test('an active rental blocks the action; a booking without a choice keeps the button off', () => {
  assert.deepEqual(maintenanceDraftState(impact([], 1), {}), { disabled: true, reason: 'RENTAL_ACTIVE' });
  assert.deepEqual(maintenanceDraftState(impact([1, 2]), { 1: cancelChoice('Hỏng máy lạnh') }), { disabled: true, reason: 'CHOICE_MISSING' });
  assert.deepEqual(maintenanceDraftState(impact([1]), { 1: cancelChoice('   ') }), { disabled: true, reason: 'REASON_MISSING' });
  assert.deepEqual(maintenanceDraftState(impact([1]), { 1: transferChoice(null) }), { disabled: true, reason: 'TARGET_MISSING' });
  assert.deepEqual(maintenanceDraftState(impact([1]), { 1: cancelChoice('x'.repeat(256)) }), { disabled: true, reason: 'REASON_TOO_LONG' });
  assert.deepEqual(maintenanceDraftState(impact([]), {}), { disabled: false, reason: null });
  assert.deepEqual(maintenanceDraftState(impact([1, 2]), { 1: transferChoice(5), 2: cancelChoice('Đặt nhầm') }), { disabled: false, reason: null });
});

test('the request carries one resolution per held booking, in booking order, with trimmed reasons', () => {
  assert.deepEqual(resolutionsOf(impact([1, 2]), { 2: cancelChoice('  Đặt nhầm '), 1: transferChoice(5) }), [
    { bookingId: 1, action: 'TRANSFER', targetRoomId: 5 }, { bookingId: 2, action: 'CANCEL', reason: 'Đặt nhầm' },
  ]);
  assert.deepEqual(resolutionsOf(impact([]), { 9: cancelChoice('Không còn') }), []); // a choice for a booking that is gone is dropped
});

test('after the plan changed, the choices that still apply stay and the others go', () => {
  const before = { 1: transferChoice(5), 2: cancelChoice('Đặt nhầm'), 3: cancelChoice('Cũ') };
  assert.deepEqual(choicesAfterReload(impact([1, 2, 4]), before), { 1: transferChoice(5), 2: cancelChoice('Đặt nhầm') });
});

test('a stay window is shown in Vietnam time whatever the device zone', async () => {
  const { formatStayWindow } = await import('../src/features/study-rooms/maintenance-view.ts');
  assert.equal(formatStayWindow('2026-12-05T07:00:00.000Z', '2026-12-05T09:00:00.000Z'), '05/12 14:00–16:00');
  assert.equal(formatStayWindow('2026-12-05T16:30:00.000Z', '2026-12-05T18:00:00.000Z'), '05/12 23:30 – 06/12 01:00'); // crosses midnight in Vietnam
});
