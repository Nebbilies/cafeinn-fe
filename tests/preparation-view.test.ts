import assert from 'node:assert/strict';
import test from 'node:test';

// The device runs in UTC−8; deadlines and send times must still read in Vietnam time.
process.env.TZ = 'America/Los_Angeles';

const { formatElapsed, lineProgress, prepareQuantityOptions, preparationLocationView, selectedOrderFromUrl, waitView } = await import('../src/features/orders/preparation-view.ts');

const sent = '2026-12-05T13:42:00.000Z'; // 20:42 in Vietnam
const deadline = '2026-12-05T13:57:00.000Z'; // + 15 minutes
const at = (iso: string, offsetMs = 0) => Date.parse(iso) + offsetMs;

test('R17 the wait shows mm:ss (h:mm:ss past an hour) and the deadline and send time in Vietnam time', () => {
  assert.deepEqual(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(sent, 5 * 60_000 + 20_000) }), {
    elapsed: '05:20', deadline: '20:57', sentAt: '20:42:00', overdue: false,
  });
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(sent, 65 * 60_000 + 3_000) })?.elapsed, '1:05:03');
  assert.equal(formatElapsed(-5_000), '00:00'); // device clock behind the server
  assert.equal(waitView({ oldestPendingAt: null, deadlineAt: null, now: at(sent) }), null);
});

test('R17 the order is overdue exactly at the deadline, not one second before', () => {
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(deadline, -1_000) })?.overdue, false);
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(deadline) })?.overdue, true);
  assert.equal(waitView({ oldestPendingAt: sent, deadlineAt: deadline, now: at(deadline, 60_000) })?.overdue, true);
});

test('D9 a line shows its four counts; the quantity picker offers 1 … remaining', () => {
  assert.deepEqual(lineProgress({ quantity: 3, preparedQuantity: 1, cancelledQuantity: 0, remainingQuantity: 2 }), { ordered: 3, prepared: 1, cancelled: 0, remaining: 2 });
  assert.deepEqual(prepareQuantityOptions({ remainingQuantity: 3 }), [1, 2, 3]);
  assert.deepEqual(prepareQuantityOptions({ remainingQuantity: 0 }), []);
});

test('queue locations and the selected order from the URL', () => {
  assert.deepEqual(preparationLocationView({ serviceType: 'DINE_IN', location: 'B01' }), { key: 'orders.location.table', values: { code: 'B01' } });
  assert.deepEqual(preparationLocationView({ serviceType: 'STUDY_ROOM', location: 'P02 · Phòng Lá' }), { key: 'orders.location.roomText', values: { label: 'P02 · Phòng Lá' } });
  assert.deepEqual(preparationLocationView({ serviceType: 'TAKEAWAY', location: null }), { key: 'orders.location.TAKEAWAY', values: {} });
  assert.equal(selectedOrderFromUrl(new URLSearchParams('order=12')), 12);
  assert.equal(selectedOrderFromUrl(new URLSearchParams('order=1234567890')), 1_234_567_890);
  assert.equal(selectedOrderFromUrl(new URLSearchParams('order=0')), null);
  assert.equal(selectedOrderFromUrl(new URLSearchParams('')), null);
});
