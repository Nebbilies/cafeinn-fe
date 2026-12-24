import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const view = await import('../src/features/shifts/shift-view.ts');

const entry = (over: object) => ({
  key: 'ORDER:1', kind: 'ORDER', code: 'DH001', location: 'B01', order: { id: 1, code: 'DH001' }, paid: 0, due: 10_000, pendingUnits: 0,
  state: 'UNPAID', targetId: 1, ...over,
}) as never;

test('amount fields accept grouped whole amounts only; a pasted fraction is invalid, not stripped', () => {
  assert.deepEqual(view.typedAmount('500000'), { text: '500000', invalidPaste: false });
  assert.equal(view.formattedAmount(view.typedAmount('500000'), 'vi').text, '500.000');
  assert.equal(view.formattedAmount(view.typedAmount('500.000'), 'en').text, '500,000');
  assert.equal(view.amountOf(view.typedAmount('0')), 0);
  assert.equal(view.amountOf(view.typedAmount('')), null);
  assert.equal(view.amountInvalid(view.typedAmount('')), false);
  for (const raw of ['12a', '12,5', '12.5', '1..000', '-5']) {
    const field = view.typedAmount(raw);
    assert.equal(view.amountOf(field), null, raw);
    assert.equal(view.amountInvalid(field), true, raw);
    assert.equal(view.formattedAmount(field, 'vi').text, raw);
  }
  const fraction = view.pastedAmount('', '1.5', 0, 0, 'vi');
  assert.deepEqual([view.amountOf(fraction), view.amountInvalid(fraction)], [null, true]);
  assert.equal(view.amountOf(view.pastedAmount('999', '200.000 ₫', 0, 3, 'vi')), 200_000);
});

test('a paste joins the digits as they were copied, with their leading zeros', () => {
  for (const [pasted, expected] of [['000', 1_000], ['007', 1_007], ['0.500', 10_500], ['500', 1_500]] as const) {
    assert.equal(view.amountOf(view.pastedAmount('1', pasted, 1, 1, 'vi')), expected, pasted);
  }
  assert.equal(view.pastedAmount('1.234', '00', 1, 5, 'vi').text, '100');
  assert.deepEqual(view.pastedAmount('1', '0.5', 1, 1, 'vi'), { text: '1', invalidPaste: true });
  assert.equal(view.amountOf(view.pastedAmount('1..000', '5', 0, 0, 'vi')), null);
  assert.equal(view.amountOf(view.pastedAmount('12,5', '300.000', 0, 4, 'vi')), 300_000);
});

test('S3 opening cash preview is handover + top-up, and missing without a valid top-up', () => {
  assert.deepEqual([view.openingCash(675_000, 0), view.openingCash(675_000, 100_000), view.openingCash(675_000, null)], [675_000, 775_000, null]);
  assert.deepEqual(view.quickTopUps, [0, 100_000, 500_000]);
});

test('S9 the difference is counted − expected and shows its sign', () => {
  assert.equal(view.cashDifference(675_000, null), null);
  const money = (value: number) => `${value} ₫`;
  assert.equal(view.signedMoney(view.cashDifference(675_000, 670_000)!, money), '−5000 ₫');
  assert.equal(view.signedMoney(view.cashDifference(675_000, 680_000)!, money), '+5000 ₫');
  assert.equal(view.signedMoney(0, money), '0 ₫');
});

test('S8 closing needs an amount and the whole current list confirmed', () => {
  const base = { counted: 0, invalid: false, cashChange: null, backlogKeys: ['ORDER:1'], confirmedKeys: ['ORDER:1'], running: false };
  assert.deepEqual(view.closeState(base), { disabled: false, reasonKey: null });
  assert.deepEqual(view.closeState({ ...base, counted: null }), { disabled: true, reasonKey: 'close.enterCount' });
  assert.deepEqual(view.closeState({ ...base, counted: null, invalid: true }), { disabled: true, reasonKey: 'amount.invalid' });
  assert.deepEqual(view.closeState({ ...base, confirmedKeys: [] }), { disabled: true, reasonKey: 'close.confirmFirst' });
  // An item that appears after the confirmation needs a new one; one that was finished does not.
  assert.equal(view.closeState({ ...base, backlogKeys: ['ORDER:1', 'ORDER:2'] }).reasonKey, 'close.confirmFirst');
  assert.equal(view.closeState({ ...base, confirmedKeys: ['ORDER:1', 'ORDER:2'] }).disabled, false);
  assert.equal(view.closeState({ ...base, backlogKeys: [], confirmedKeys: [] }).disabled, false);
  assert.deepEqual(view.closeState({ ...base, running: true }), { disabled: true, reasonKey: null });
});

test('S10 expected cash that moved since it was confirmed stops closing until the new amount is confirmed', () => {
  assert.equal(view.expectedCashChange(995_000, 995_000), null);
  assert.deepEqual(view.expectedCashChange(995_000, 1_124_000), { from: 995_000, to: 1_124_000 });
  const ready = { counted: 1_124_000, invalid: false, backlogKeys: [], confirmedKeys: [], running: false };
  // Also when the count happens to match the new amount: the surplus the user saw may not disappear unseen.
  assert.deepEqual(view.closeState({ ...ready, cashChange: view.expectedCashChange(995_000, 1_124_000) }), { disabled: true, reasonKey: 'close.confirmTotals' });
  assert.deepEqual(view.closeState({ ...ready, cashChange: view.expectedCashChange(1_124_000, 1_124_000) }), { disabled: false, reasonKey: null });
});

test('S9 an explanation has 1–255 characters after trimming', () => {
  assert.equal(view.explanationError('   '), 'difference.required');
  assert.equal(view.explanationError('x'.repeat(256)), 'difference.tooLong');
  assert.equal(view.explanationError(` ${'x'.repeat(255)} `), null);
});

test('the backlog is grouped by kind in a fixed order, without empty groups', () => {
  const groups = view.backlogGroups([entry({ key: 'PAYMENT:1', kind: 'PAYMENT' }), entry({}), entry({ key: 'ORDER:2' })]);
  assert.deepEqual(groups.map((group) => [group.kind, group.entries.length]), [['ORDER', 2], ['PAYMENT', 1]]);
  assert.deepEqual(view.backlogGroups([]), []);
});

test('every entry links to the screen that resolves it', () => {
  assert.equal(view.entryHref(entry({})), '/portal/sales/payment?order=1');
  assert.equal(view.entryHref(entry({ state: 'PAID', pendingUnits: 2 })), '/portal/preparation?order=1');
  assert.equal(view.entryHref(entry({ kind: 'RENTAL', state: 'IN_USE', targetId: 7 })), '/portal/study-room-bookings?rental=7');
  // N16: the fixture backlog's rental id would open the wrong live rental, so it is plain text then.
  assert.equal(view.entryHref(entry({ kind: 'RENTAL', state: 'IN_USE', targetId: 7 }), false), '/portal/study-room-bookings?rental=7');
  assert.equal(view.entryHref(entry({ kind: 'RENTAL', state: 'IN_USE', targetId: 7 }), true), null);
  assert.equal(view.entryHref(entry({}), true), '/portal/sales/payment?order=1');
  assert.equal(view.entryHref(entry({ kind: 'PAYMENT', state: 'PENDING', targetId: 9, order: { id: 4, code: 'DH004' } })), '/portal/sales/payment?order=4&paymentId=9');
  assert.equal(view.entryHref(entry({ kind: 'PAYMENT', state: 'LATE_PAYMENT', targetId: 10, order: { id: 4, code: 'DH004' } })), '/portal/sales/payment?order=4&paymentId=10');
  // Money without an order has no screen until the refund list exists (BL-062).
  assert.equal(view.entryHref(entry({ kind: 'PAYMENT', state: 'REFERENCE_MISMATCH', order: null })), null);
  assert.equal(view.entryHref(entry({ kind: 'REFUND', state: 'APPROVED' })), null);
});

test('a walk-in rental, whose code is its room, does not repeat the room code', () => {
  assert.equal(view.entryLocation(entry({ code: 'P04', location: 'P04 · Phòng Gió' })), 'Phòng Gió');
  assert.equal(view.entryLocation(entry({ code: 'DP015', location: 'P02 · Phòng Lá' })), 'P02 Phòng Lá');
  assert.equal(view.entryLocation(entry({ location: null })), null);
});

test('times are shown in Vietnam time with their day', () => {
  assert.equal(view.formatShiftTime('2026-12-15T17:30:00.000Z'), '00:30 (16/12/2026)');
});

test('live shift return keeps the original supported screen and fixture routes ignore it', async () => {
  const { readShiftReturn, openShiftPath } = await import('../src/features/shifts/shift-navigation.ts');
  const routes = [
    ['/portal/sales?table=2&area=1&page=3', 'pos'],
    ['/portal/sales?new=takeaway', 'pos'],
    ['/portal/sales/live-payment?order=3&from=rental&source=live&rental=5', 'payment'],
    ['/portal/study-room-bookings?rental=5', 'rental'],
  ] as const;
  for (const [href, kind] of routes) {
    const query = new URL(openShiftPath('live', href), 'https://cafeinn.invalid').searchParams;
    assert.deepEqual(readShiftReturn(query.get('returnTo')!), { kind, href });
    assert.equal(openShiftPath('fixture', href), '/portal/shifts?source=fixture');
  }
  assert.equal(readShiftReturn(undefined), undefined);
  for (const invalid of ['/portal/sales?table=0', '/portal/sales?table=1&order=2',
    '/portal/sales/live-payment?order=3&from=rental&source=live', '/portal/study-room-bookings']) {
    assert.deepEqual(readShiftReturn(invalid), { kind: 'pos', href: '/portal/sales' });
  }
});
