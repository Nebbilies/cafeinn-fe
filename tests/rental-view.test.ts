import assert from 'node:assert/strict';
import test from 'node:test';

const {
  bookingDialogButtons, bookingStatusKey, checkInBlockerKey, checkoutResultView, initialExtensionTarget,
  checkoutPreviewChargeView, formatInstantTime, moveReasonKey, splitDialogButtons, walkInEstimateMinutes, readyBlockerKey, rentalActionToast, rentalDialogButtons, rentalStatusKey, stepExpectedCheckout,
  checkoutLabelKeys, createResultGate, visibleRentalDialogButtons, walkInSelectionButtons,
} = await import('../src/features/room-bookings/rental-view.ts');

type Rental = Parameters<typeof rentalDialogButtons>[0];
type Booking = Parameters<typeof bookingDialogButtons>[0];

const inUse: Rental = {
  id: 7, room: { id: 2, code: 'P02', name: 'Phòng Lá' }, booking: { id: 15, code: 'DP015' }, checkInType: 'BOOKED',
  contactName: 'Nguyễn Lan', phone: '092 222 3333', guestCount: 3,
  checkedInAt: '2026-12-05T02:30:00.000Z', expectedCheckoutAt: '2026-12-05T04:30:00.000Z', checkedOutAt: null,
  snapshot: { hourlyRate: 60_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 },
  status: 'IN_USE', endReason: null, movedFromRentalId: null, movedToRentalId: null, overstay: false, estimatedAmount: 120_000,
  billing: null, order: null, readyBlockers: [], allowedActions: ['EXTEND', 'MOVE', 'CHECK_OUT'],
};
const order = { id: 3, code: 'DH003', status: 'OPEN' as const, paymentState: 'UNPAID' as const, roomCharge: 120_000, itemsAmount: 0, paidAmount: 0, total: 120_000 };
const checkedOut: Rental = {
  ...inUse, status: 'CHECKED_OUT', endReason: 'CHECKED_OUT', checkedOutAt: '2026-12-05T04:30:00.000Z',
  billing: { actualMinutes: 120, billableMinutes: 120, amount: 120_000 }, order, readyBlockers: ['ORDER_UNPAID'], allowedActions: ['CHECK_OUT', 'PAY'],
};
const paid: Rental = { ...checkedOut, order: { ...order, status: 'PAID', paymentState: 'PAID', paidAmount: 120_000 }, readyBlockers: [], allowedActions: ['CHECK_OUT', 'CONFIRM_READY'] };
const moved: Rental = { ...checkedOut, endReason: 'MOVED', movedToRentalId: 8, readyBlockers: [], allowedActions: ['CONFIRM_READY'] };
const completed: Rental = { ...paid, status: 'COMPLETED', allowedActions: [] };

const held: Booking = {
  id: 15, bookingCode: 'DP015', roomId: 2, roomCode: 'P02', roomName: 'Phòng Lá', contactName: 'Nguyễn Lan', phone: '092 222 3333', email: null,
  channel: 'STAFF_ASSISTED', guestCount: 3, expectedCheckinAt: '2026-12-05T02:30:00.000Z', expectedCheckoutAt: '2026-12-05T04:30:00.000Z',
  status: 'HELD', createdAt: '2026-12-04T02:30:00.000Z', allowedActions: ['CHECK_IN', 'CANCEL', 'MARK_NO_SHOW'], checkInBlocker: null, rental: null,
};

const ids = (buttons: Array<{ id: string; disabled: boolean; reasonKey: string | null }>) => buttons.map(({ id, disabled, reasonKey }) => [id, disabled, reasonKey]);

test('an in-use rental shows items (BL-058), extend, move and checkout in the Figma order', () => {
  assert.deepEqual(ids(rentalDialogButtons(inUse)), [
    ['orderItems', false, null], ['extend', false, null], ['move', false, null], ['checkOut', false, null],
  ]);
  assert.deepEqual(ids(rentalDialogButtons({ ...inUse, allowedActions: ['CHECK_OUT'] })), [['orderItems', false, null], ['checkOut', false, null]]);
});

test('a checked-out rental shows payment (BL-060) while the server allows PAY, and ready per the server', () => {
  assert.deepEqual(ids(rentalDialogButtons(checkedOut)), [['pay', false, null], ['confirmReady', true, 'roomBookings.readyBlockers.ORDER_UNPAID']]);
  // Payment follows the server's PAY: without it (locked or settled elsewhere) there is no button.
  assert.deepEqual(ids(rentalDialogButtons({ ...checkedOut, allowedActions: ['CHECK_OUT'] })), [['confirmReady', true, 'roomBookings.readyBlockers.ORDER_UNPAID']]);
  assert.deepEqual(ids(rentalDialogButtons(paid)), [['confirmReady', false, null]]);
  assert.deepEqual(ids(rentalDialogButtons({ ...paid, readyBlockers: ['ITEMS_PENDING'], allowedActions: ['CHECK_OUT'] })), [['confirmReady', true, 'roomBookings.readyBlockers.ITEMS_PENDING']]);
  assert.deepEqual(ids(rentalDialogButtons(moved)), [['confirmReady', false, null]]); // R16a, no payment here
  assert.deepEqual(rentalDialogButtons(completed), []);
  assert.ok(!rentalDialogButtons(checkedOut).some((button) => button.id === 'checkOut')); // retries only, never a button
});

test('held booking buttons follow allowed actions and the check-in blocker', () => {
  assert.deepEqual(ids(bookingDialogButtons(held)), [['checkIn', false, null], ['cancel', false, null], ['markNoShow', false, null]]);
  assert.deepEqual(ids(bookingDialogButtons({ ...held, allowedActions: ['CANCEL'], checkInBlocker: 'ROOM_NOT_READY' })), [
    ['checkIn', true, 'roomBookings.checkInBlockers.ROOM_NOT_READY'], ['cancel', false, null],
  ]);
  assert.deepEqual(ids(bookingDialogButtons({ ...held, status: 'CHECKED_IN', allowedActions: [], rental: { id: 7, status: 'IN_USE' } })), []);
});

test('status texts: D7 for rentals, "checked out" for bookings whose rental ended', () => {
  assert.equal(rentalStatusKey(inUse), 'roomBookings.rental.status.IN_USE');
  assert.equal(rentalStatusKey(checkedOut), 'roomBookings.rental.status.CHECKED_OUT_UNPAID');
  assert.equal(rentalStatusKey(paid), 'roomBookings.rental.status.CHECKED_OUT_PAID');
  assert.equal(rentalStatusKey(moved), 'roomBookings.rental.status.MOVED');
  assert.equal(rentalStatusKey(completed), 'roomBookings.rental.status.COMPLETED');
  assert.equal(bookingStatusKey(held), 'roomBookings.status.HELD');
  assert.equal(bookingStatusKey({ ...held, status: 'CHECKED_IN', rental: { id: 7, status: 'IN_USE' } }), 'roomBookings.status.CHECKED_IN');
  assert.equal(bookingStatusKey({ ...held, status: 'CHECKED_IN', rental: { id: 7, status: 'CHECKED_OUT' } }), 'roomBookings.status.CHECKED_OUT');
  assert.equal(bookingStatusKey({ ...held, status: 'CHECKED_IN', rental: { id: 7, status: 'COMPLETED' } }), 'roomBookings.status.CHECKED_OUT');
});

test('reason keys for blockers and transfer targets', () => {
  assert.equal(readyBlockerKey('ITEMS_PENDING'), 'roomBookings.readyBlockers.ITEMS_PENDING');
  assert.equal(checkInBlockerKey('TOO_EARLY'), 'roomBookings.checkInBlockers.TOO_EARLY');
  assert.equal(moveReasonKey('CAPACITY_EXCEEDED'), 'roomBookings.rental.moveReasons.CAPACITY_EXCEEDED');
});

test('the extension dialog proposes the end + 60 minutes and steps by 30; the server validates', () => {
  assert.equal(initialExtensionTarget(inUse), '2026-12-05T05:30:00.000Z');
  assert.equal(stepExpectedCheckout('2026-12-05T05:30:00.000Z', 1), '2026-12-05T06:00:00.000Z');
  assert.equal(stepExpectedCheckout('2026-12-05T05:30:00.000Z', -3), '2026-12-05T04:00:00.000Z');
  assert.equal(formatInstantTime('2026-12-05T05:30:40.000Z'), '12:30'); // Vietnam time, seconds hidden
});

test('the checkout result reads the returned rental only, never a preview', () => {
  assert.equal(checkoutResultView(inUse), null);
  const preview = { at: '2026-12-05T04:29:50.000Z', actualMinutes: 119, billableMinutes: 120, roomCharge: 999, itemsAmount: 0, total: 999 };
  const view = checkoutResultView(Object.assign({}, checkedOut, { preview }));
  assert.deepEqual(view, {
    checkedOutAt: '2026-12-05T04:30:00.000Z', actualMinutes: 120, billableMinutes: 120, amount: 120_000,
    orderCode: 'DH003', orderRoomCharge: 120_000, orderTotal: 120_000, partOfOrder: false,
  });
});

test('after a transfer the room charge row shows the order, and this rental as a part of it', () => {
  // P02 45,000 then P08 15,000 on one order (R12): the rows must add up to the total.
  const second: Rental = {
    ...checkedOut, billing: { actualMinutes: 0, billableMinutes: 15, amount: 15_000 },
    order: { ...order, roomCharge: 60_000, total: 60_000 },
  };
  const view = checkoutResultView(second)!;
  assert.deepEqual([view.orderRoomCharge, view.amount, view.partOfOrder, view.orderTotal], [60_000, 15_000, true, 60_000]);
  assert.equal(checkoutResultView({ ...second, order: null })!.partOfOrder, false);
});

test('toasts after rental actions name the room, or the new end for an extension', () => {
  assert.deepEqual(rentalActionToast('extended', inUse), { key: 'roomBookings.rental.extend.toast', values: { room: 'P02', time: '11:30' } });
  assert.equal(rentalActionToast('moved', inUse).key, 'roomBookings.rental.move.toast');
  assert.equal(rentalActionToast('checkedOut', checkedOut).key, 'roomBookings.rental.checkout.unpaidToast');
  assert.equal(rentalActionToast('checkedOut', paid).key, 'roomBookings.rental.checkout.toast');
  assert.equal(rentalActionToast('ready', completed).key, 'roomBookings.rental.readyToast');
});

test('the walk-in estimate uses the selected cells and the room minimum, not the minutes left', () => {
  // 10:11 with cells 10:00–11:00: 60 minutes (not 49, which gave 81,667 at 100,000/h).
  assert.equal(walkInEstimateMinutes(60, 60), 60);
  assert.equal(walkInEstimateMinutes(30, 60), 60); // billing applies the minimum (R6)
  assert.equal(walkInEstimateMinutes(120, 60), 120);
});

test('BH10 buttons: up to two actions share the close row; three or more put the secondary ones on a row above', () => {
  const rows = (buttons: Array<{ id: string; disabled: boolean; reasonKey: string | null }>) => splitDialogButtons(buttons).map((row) => row.map((button) => button.id));
  // In use: items, extend, move above; checkout with close below.
  assert.deepEqual(rows(rentalDialogButtons(inUse)), [['orderItems', 'extend', 'move'], ['checkOut']]);
  // Checked out: payment and ready fit with "Về lịch" on one row.
  assert.deepEqual(rows(rentalDialogButtons(checkedOut)), [['pay', 'confirmReady']]);
  assert.deepEqual(rows(rentalDialogButtons(completed)), [[]]);
  // Held booking with all three actions: no-show and cancel above, check-in with close below.
  assert.deepEqual(rows(bookingDialogButtons(held)), [['cancel', 'markNoShow'], ['checkIn']]);
  assert.deepEqual(rows(bookingDialogButtons({ ...held, allowedActions: ['CHECK_IN', 'CANCEL'] })), [['cancel', 'checkIn']]);
});

test('the checkout preview shows this rental as a part when the order already holds earlier rentals', () => {
  const preview = { at: '2026-12-05T03:10:00.000Z', actualMinutes: 0, billableMinutes: 15, roomCharge: 60_000, itemsAmount: 0, total: 60_000 };
  // After a transfer the open order already holds 45,000 for P02 (R12): this rental is 15,000.
  const transferred: Rental = { ...inUse, order: { ...order, roomCharge: 45_000, total: 45_000 } };
  assert.deepEqual(checkoutPreviewChargeView(transferred, preview), { roomCharge: 60_000, rentalCharge: 15_000, partOfOrder: true });
  // One rental only (no order yet, or nothing billed on it): the short line.
  assert.deepEqual(checkoutPreviewChargeView(inUse, { ...preview, roomCharge: 120_000 }), { roomCharge: 120_000, rentalCharge: 120_000, partOfOrder: false });
  assert.equal(checkoutPreviewChargeView({ ...inUse, order: { ...order, roomCharge: 0 } }, preview).partOfOrder, false);
  // A paid linked order is not reused by checkout (D14 of BL-058): the preview holds this rental only.
  const paidEarlier: Rental = { ...inUse, order: { ...order, status: 'PAID', paymentState: 'PAID', roomCharge: 45_000, total: 45_000, paidAmount: 45_000 } };
  assert.deepEqual(checkoutPreviewChargeView(paidEarlier, { ...preview, roomCharge: 15_000 }), { roomCharge: 15_000, rentalCharge: 15_000, partOfOrder: false });
});

test('fixture BH10 cannot pass a rental ID to live POS when rooms are not live', () => {
  assert.deepEqual(
    visibleRentalDialogButtons(inUse, false, true).map((button) => button.id),
    ['extend', 'move', 'checkOut'],
  );
  assert.deepEqual(
    visibleRentalDialogButtons(inUse, false, false).map((button) => button.id),
    ['orderItems', 'extend', 'move', 'checkOut'],
  );
  assert.deepEqual(
    visibleRentalDialogButtons(inUse, true, true).map((button) => button.id),
    ['orderItems', 'extend', 'move', 'checkOut'],
  );
});

test('BH10 buttons for each switch combination: ordering needs both sources alike, payment needs fixture rooms', () => {
  const ids = (rental: Rental, liveRooms: boolean, liveOrders: boolean) => visibleRentalDialogButtons(rental, liveRooms, liveOrders).map((button) => button.id);
  // [rooms, orders] → in use, checked out with PAY
  const table: [boolean, boolean, string[], string[]][] = [
    [false, false, ['orderItems', 'extend', 'move', 'checkOut'], ['pay', 'confirmReady']],
    [false, true, ['extend', 'move', 'checkOut'], ['pay', 'confirmReady']],
    [true, false, ['extend', 'move', 'checkOut'], ['confirmReady']],
    [true, true, ['orderItems', 'extend', 'move', 'checkOut'], ['confirmReady']],
  ];
  for (const [liveRooms, liveOrders, inUseIds, checkedOutIds] of table) {
    assert.deepEqual(ids(inUse, liveRooms, liveOrders), inUseIds, `in use ${liveRooms} ${liveOrders}`);
    assert.deepEqual(ids(checkedOut, liveRooms, liveOrders), checkedOutIds, `checked out ${liveRooms} ${liveOrders}`);
  }
  // Ready stays disabled by the server's blocker (N14), whatever the switches.
  assert.equal(visibleRentalDialogButtons(checkedOut, true, true).find((button) => button.id === 'confirmReady')?.reasonKey, 'roomBookings.readyBlockers.ORDER_UNPAID');
  // Held bookings keep check-in, cancel and no-show in every mode.
  assert.deepEqual(bookingDialogButtons(held).map((button) => button.id), ['checkIn', 'cancel', 'markNoShow']);
});

test('D29: checkout labels follow the rooms switch', () => {
  assert.deepEqual(checkoutLabelKeys(false), { button: 'roomBookings.rental.buttons.checkOut', confirm: 'roomBookings.rental.checkout.confirm' });
  assert.deepEqual(checkoutLabelKeys(true), { button: 'roomBookings.rental.buttons.checkOutLive', confirm: 'roomBookings.rental.checkout.confirmLive' });
});

test('D25: the current cell allows walk-in in both modes; only the fixture reserves it for walk-ins', () => {
  assert.deepEqual(walkInSelectionButtons(false, true), { walkIn: true, onlyWalkIn: true });
  assert.deepEqual(walkInSelectionButtons(true, true), { walkIn: true, onlyWalkIn: false });
  assert.deepEqual(walkInSelectionButtons(false, false), { walkIn: false, onlyWalkIn: false });
  assert.deepEqual(walkInSelectionButtons(true, false), { walkIn: false, onlyWalkIn: false });
});

test('a late write result reaches its handler only while what sent it is still open', () => {
  const gate = createResultGate();
  const seen: string[] = [];
  const handler = (value: string) => { seen.push(value); };
  // Nothing open: nothing is accepted.
  gate.guard(handler)('nothing open');
  gate.open();
  const first = gate.guard(handler);
  first('on time');
  // Closed, then another dialog or rental opened before the answer: the old result is dropped.
  const late = gate.guard(handler);
  gate.close();
  late('after close');
  gate.open();
  late('after reopen');
  // The new session's own results still arrive.
  gate.guard(handler)('new session');
  assert.deepEqual(seen, ['on time', 'new session']);
});
