import assert from 'node:assert/strict';
import test from 'node:test';

const { cancelDialogInitialFocus, cancelReasonOf, maxCancelReasonLength, quickCancelReasonKeys } = await import('../src/features/room-bookings/booking-cancel.ts');

test('B7: the reason is trimmed and must be 1 to 255 characters', () => {
  assert.equal(cancelReasonOf('  Khách báo hủy  '), 'Khách báo hủy');
  assert.equal(cancelReasonOf(''), null);
  assert.equal(cancelReasonOf('   '), null);
  assert.equal(cancelReasonOf('a'.repeat(255)), 'a'.repeat(255));
  assert.equal(cancelReasonOf('a'.repeat(256)), null);
  assert.equal(cancelReasonOf(` ${'a'.repeat(255)} `), 'a'.repeat(255)); // the limit counts the trimmed text
  assert.equal(maxCancelReasonLength, 255);
});

test('B7: the quick reasons are "Khách báo hủy" and "Đặt nhầm" in both modes', () => {
  assert.deepEqual([...quickCancelReasonKeys], ['customerCancelled', 'bookedByMistake']);
});

test('the cancel dialog never opens with focus on the button that cancels', () => {
  // A staff cancellation starts in the reason field; a guest's has no field, so focus stays on the dialog's first control.
  assert.equal(cancelDialogInitialFocus(true), 'reason');
  assert.equal(cancelDialogInitialFocus(false), 'default');
});
