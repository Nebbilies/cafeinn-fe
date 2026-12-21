import assert from 'node:assert/strict';
import test from 'node:test';

// The device runs in UTC−8; deadlines and send times must still read in Vietnam time.
process.env.TZ = 'America/Los_Angeles';

const { pendingPreparationLines, prepareQuantityOptions, preparationLocationView, selectedOrderFromUrl, waitView } = await import('../src/features/orders/preparation-view.ts');

const sent = '2026-12-05T13:42:00.000Z'; // 20:42 in Vietnam
const deadline = '2026-12-05T13:57:00.000Z'; // + 15 minutes
const at = (iso: string, offsetMs = 0) => Date.parse(iso) + offsetMs;

test('R17 the wait uses whole minutes and the deadline in Vietnam time', () => {
  assert.deepEqual(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(sent, 5 * 60_000 + 20_000) }), {
    elapsedMinutes: 5, overdueMinutes: 0, deadline: '20:57', overdue: false,
  });
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(sent, 65 * 60_000 + 3_000) })?.elapsedMinutes, 65);
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(sent, -5_000) })?.elapsedMinutes, 0);
  assert.equal(waitView({ oldestPendingAt: null, deadlineAt: null, now: at(sent) }), null);
});

test('R17 the order is overdue exactly at the deadline, not one second before', () => {
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(deadline, -1_000) })?.overdue, false);
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(deadline) })?.overdue, true);
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(deadline, 60_000) })?.overdueMinutes, 1);
});

test('the quantity picker offers 1 … remaining', () => {
  assert.deepEqual(prepareQuantityOptions({ remainingQuantity: 3 }), [1, 2, 3]);
  assert.deepEqual(prepareQuantityOptions({ remainingQuantity: 0 }), []);
});

test('R14 bulk preparation sends only remaining quantities from the displayed lines', () => {
  assert.deepEqual(pendingPreparationLines([
    { id: 12, remainingQuantity: 2 },
    { id: 13, remainingQuantity: 0 },
    { id: 14, remainingQuantity: 1 },
  ]), [{ orderItemId: 12, quantity: 2 }, { orderItemId: 14, quantity: 1 }]);
});

test('queue locations and the selected order from the URL', () => {
  assert.deepEqual(preparationLocationView({ serviceType: 'DINE_IN', location: 'B01' }), { key: 'orders.location.table', values: { code: 'B01' } });
  assert.deepEqual(preparationLocationView({ serviceType: 'STUDY_ROOM', location: 'P02 · Phòng Lá' }), { key: 'orders.location.roomText', values: { label: 'Phòng Lá' }, roomCode: 'P02' });
  assert.deepEqual(preparationLocationView({ serviceType: 'STUDY_ROOM', location: 'Phòng Lá' }), { key: 'orders.location.roomText', values: { label: 'Phòng Lá' } });
  assert.deepEqual(preparationLocationView({ serviceType: 'TAKEAWAY', location: null }), { key: 'orders.location.TAKEAWAY', values: {} });
  assert.equal(selectedOrderFromUrl(new URLSearchParams('order=12')), 12);
  assert.equal(selectedOrderFromUrl(new URLSearchParams('order=1234567890')), 1_234_567_890);
  assert.equal(selectedOrderFromUrl(new URLSearchParams('order=0')), null);
  assert.equal(selectedOrderFromUrl(new URLSearchParams('')), null);
});
