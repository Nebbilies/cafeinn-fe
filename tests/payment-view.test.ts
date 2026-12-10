import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const view = await import('../src/features/payments/payment-view.ts');
const { paymentPollInterval } = await import('../src/features/payments/api/payments.queries.ts');

const params = (query: string) => new URLSearchParams(query);
const order = (fields: Record<string, unknown>) => ({ id: 3, code: 'DH003', status: 'OPEN', table: null, rental: null, serviceType: 'DINE_IN', ...fields }) as never;

test('D11 quick cash amounts: the exact amount and the next two steps above it', () => {
  assert.deepEqual(view.quickCashAmounts(70_000), [70_000, 100_000, 200_000]);
  assert.deepEqual(view.quickCashAmounts(175_000), [175_000, 200_000, 500_000]);
  assert.deepEqual(view.quickCashAmounts(230_000), [230_000, 500_000]);
  assert.deepEqual(view.quickCashAmounts(480_000), [480_000, 500_000]);
  assert.deepEqual(view.quickCashAmounts(100_000), [100_000, 200_000, 500_000]);
  assert.deepEqual(view.quickCashAmounts(600_000), [600_000]);
});

test('cash input accepts separators and the currency sign, and rejects anything else', () => {
  assert.equal(view.parseCashInput('200.000'), 200_000);
  assert.equal(view.parseCashInput('200,000 ₫'), 200_000);
  assert.equal(view.parseCashInput(' 200 000 '), 200_000);
  assert.equal(view.parseCashInput('0050000'), 50_000);
  assert.equal(view.parseCashInput(''), null);
  assert.equal(view.parseCashInput('20k'), null);
  assert.equal(view.parseCashInput('-5'), null);
  assert.equal(view.parseCashInput('1'.repeat(13)), null);
  assert.equal(view.formatCashInput(200_000, 'vi'), '200.000');
  assert.equal(view.formatCashInput(200_000, 'en'), '200,000');
  assert.equal(view.formatCashInput(null, 'vi'), '');
});

test('P5 change preview: only for an amount that covers the due amount (D4)', () => {
  assert.equal(view.changePreview(175_000, 200_000), 25_000);
  assert.equal(view.changePreview(175_000, 175_000), 0);
  assert.equal(view.changePreview(175_000, 100_000), null);
  assert.equal(view.changePreview(175_000, null), null);
});

test('collect state: the server blocker first, then the entered cash, then a running request', () => {
  const summary = { blockers: [], allowedActions: ['PAY_CASH', 'PAY_QR'], amounts: { due: 175_000 } } as never;
  const run = (fields: Record<string, unknown>) => view.collectState({ summary, method: 'CASH', cash: 200_000, running: false, ...fields });
  assert.deepEqual(run({}), { disabled: false, reasonKey: null });
  assert.deepEqual(run({ cash: null }), { disabled: true, reasonKey: 'cash.enterAmount' });
  assert.deepEqual(run({ cash: 100_000 }), { disabled: true, reasonKey: 'cash.short' });
  assert.deepEqual(run({ running: true }), { disabled: true, reasonKey: null });
  assert.deepEqual(run({ method: 'BANK_TRANSFER', cash: null }), { disabled: false, reasonKey: null });
  for (const blocker of ['SHIFT_NOT_OPEN', 'PAYMENT_PENDING', 'PAYMENT_NEEDS_RECONCILIATION', 'ORDER_ALREADY_PAID']) {
    assert.deepEqual(view.collectState({ summary: { blockers: [blocker], allowedActions: [], amounts: { due: 1 } } as never, method: 'CASH', cash: 5, running: false }), { disabled: true, reasonKey: `blockers.${blocker}` });
  }
});

test('payment state, method and reconciliation views (D22: recheck only for ORDER_UPDATE_FAILED and NO_OPEN_SHIFT)', () => {
  for (const state of ['UNPAID', 'AWAITING_BANK', 'NEEDS_RECONCILIATION', 'PAID', 'CANCELLED'] as const) assert.equal(view.paymentStateKey(state), `state.${state}`);
  assert.equal(view.paymentMethodKey('CASH'), 'method.CASH');
  assert.deepEqual(view.reconcileView({ method: 'CASH', reconciliationReason: 'ORDER_UPDATE_FAILED' }), { titleKey: 'reconcile.title.CASH_RECORDED', reasonKey: 'reconcile.reason.ORDER_UPDATE_FAILED', recheck: true, showReported: false });
  assert.equal(view.reconcileView({ method: 'BANK_TRANSFER', reconciliationReason: 'ORDER_UPDATE_FAILED' }).titleKey, 'reconcile.title.ORDER_UPDATE_FAILED');
  assert.equal(view.reconcileView({ method: 'BANK_TRANSFER', reconciliationReason: 'NO_OPEN_SHIFT' }).recheck, true);
  for (const reason of ['AMOUNT_MISMATCH', 'REFERENCE_MISMATCH', 'SOURCE_INVALID', 'LATE_PAYMENT'] as const) {
    assert.equal(view.reconcileView({ method: 'BANK_TRANSFER', reconciliationReason: reason }).recheck, false);
  }
  assert.equal(view.reconcileView({ method: 'BANK_TRANSFER', reconciliationReason: 'AMOUNT_MISMATCH' }).showReported, true);
});

test('entry and return: ?order is required, from chooses Back, otherwise the order context decides', () => {
  assert.deepEqual(view.parsePaymentEntry(params('order=3')), { orderId: 3, receipt: false, from: null });
  assert.deepEqual(view.parsePaymentEntry(params('order=3&from=rental&receipt=1')), { orderId: 3, receipt: true, from: 'rental' });
  assert.deepEqual(view.parsePaymentEntry(params('order=3&from=elsewhere')), { orderId: 3, receipt: false, from: null });
  assert.equal(view.parsePaymentEntry(params('order=abc')), null);
  assert.equal(view.parsePaymentEntry(params('')), null);
  assert.equal(view.paymentPath(3), '/portal/sales/payment?order=3');
  assert.equal(view.paymentPath(3, 'rental', true), '/portal/sales/payment?order=3&from=rental&receipt=1');

  const table = { order: order({ table: { id: 1, code: 'B01' } }), roomCharges: [] };
  const roomInUse = { order: order({ serviceType: 'STUDY_ROOM', rental: { id: 7, room: { code: 'P02', name: 'Phòng Lá' }, booking: null } }), roomCharges: [] };
  const roomOut = { ...roomInUse, roomCharges: [{ rentalId: 7 }] } as never;
  const takeaway = { order: order({ serviceType: 'TAKEAWAY', id: 9 }), roomCharges: [] };
  assert.equal(view.returnPath({ from: null }, table), '/portal/sales?table=1');
  assert.equal(view.returnPath({ from: null }, roomInUse), '/portal/sales?rental=7');
  assert.equal(view.returnPath({ from: null }, roomOut), '/portal/study-room-bookings?rental=7');
  assert.equal(view.returnPath({ from: 'pos' }, roomOut), '/portal/sales?rental=7');
  assert.equal(view.returnPath({ from: 'rental' }, roomInUse), '/portal/study-room-bookings?rental=7');
  assert.equal(view.returnPath({ from: null }, takeaway), '/portal/sales?order=9');
  assert.equal(view.returnPath({ from: 'preparation' }, takeaway), '/portal/preparation?order=9');
  assert.equal(view.returnPath({ from: null }, undefined), '/portal/sales');
});

test('titles by context, elapsed clock, effective method and the poll interval (D5)', () => {
  assert.deepEqual(view.paymentTitle(order({ table: { id: 1, code: 'B01' } })), { key: 'title.DINE_IN', values: { code: 'B01' } });
  assert.deepEqual(view.paymentTitle(order({ serviceType: 'TAKEAWAY' })), { key: 'title.TAKEAWAY', values: {} });
  assert.equal(view.elapsedClock('2026-12-10T03:00:00.000Z', Date.parse('2026-12-10T03:02:15.000Z')), '02:15');
  assert.equal(view.elapsedClock('2026-12-10T03:00:00.000Z', Date.parse('2026-12-10T02:59:00.000Z')), '00:00');
  assert.equal(view.effectiveMethod('CASH', { activePayment: { id: 1, code: 'GD001', status: 'PENDING' } }), 'BANK_TRANSFER');
  assert.equal(view.effectiveMethod('CASH', { activePayment: null }), 'CASH');
  assert.equal(paymentPollInterval({ status: 'PENDING' }), 3_000);
  assert.equal(paymentPollInterval({ status: 'CONFIRMED' }), false);
  assert.equal(view.vietnamTimeRange('2026-12-10T07:00:00.000Z', '2026-12-10T09:00:00.000Z'), '14:00–16:00');
  assert.equal(view.vietnamDate('2026-12-10T18:00:00.000Z'), '11/12/2026');
});

test('R3 receipt rows: zero subtotals left out, no discount line, cash or transfer payment lines', () => {
  const cash = view.receiptRows({ amounts: { items: 115_000, surcharges: 60_000, roomCharge: 0, total: 175_000 }, method: 'CASH', amountReceived: 200_000, change: 25_000, bankReference: null });
  assert.deepEqual(cash.totals.map((row) => row.key), ['receipt.items', 'receipt.surcharges', 'receipt.total']);
  assert.deepEqual(cash.payment, [{ key: 'receipt.cashReceived', amount: 200_000 }, { key: 'receipt.change', amount: 25_000 }]);
  assert.equal(cash.internalNoteKey, 'receipt.internal');
  const transfer = view.receiptRows({ amounts: { items: 0, surcharges: 0, roomCharge: 45_000, total: 45_000 }, method: 'BANK_TRANSFER', amountReceived: 45_000, change: 0, bankReference: 'FT000001' });
  assert.deepEqual(transfer.totals.map((row) => row.key), ['receipt.roomCharge', 'receipt.total']);
  assert.deepEqual(transfer.payment.map((row) => row.key), ['receipt.transferReceived', 'receipt.change', 'receipt.bankReference']);
  assert.ok(![...cash.totals, ...cash.payment].some((row) => /discount/i.test(row.key)));
});

test('R6 receipt email: required, email format, at most 100 characters', () => {
  assert.equal(view.validateReceiptEmail('  '), 'receipt.email.required');
  assert.equal(view.validateReceiptEmail('khach@example'), 'apiErrors.INVALID_EMAIL');
  assert.equal(view.validateReceiptEmail('a b@example.com'), 'apiErrors.INVALID_EMAIL');
  assert.equal(view.validateReceiptEmail(`${'a'.repeat(89)}@example.com`), 'apiErrors.INVALID_EMAIL');
  assert.equal(view.validateReceiptEmail(`${'a'.repeat(88)}@example.com`), null);
  assert.equal(view.validateReceiptEmail(' khach@example.com '), null);
});

test('P11: BH05 keeps watching a pending QR after the summary no longer lists it', () => {
  const pending = { activePayment: { id: 4, code: 'GD004', status: 'PENDING' as const } };
  const settled = { activePayment: null };
  // The summary can refresh first (the 10 s refresh, or a demo event) and drop the request; the
  // watched id stays, so the polled detail still reports the outcome and BH06 opens.
  assert.equal(view.watchedPaymentId(null, undefined), null);
  assert.equal(view.watchedPaymentId(null, pending), 4);
  assert.equal(view.watchedPaymentId(4, settled), 4);
  assert.equal(view.watchedPaymentId(4, { activePayment: { id: 4, code: 'GD004', status: 'NEEDS_RECONCILIATION' as const } }), 4);
  assert.equal(view.watchedPaymentId(4, { activePayment: { id: 6, code: 'GD006', status: 'PENDING' as const } }), 6);
  assert.equal(view.watchedPaymentId(null, { activePayment: { id: 9, code: 'GD009', status: 'NEEDS_RECONCILIATION' as const } }), 9);
});

test('BH06 title by method: "Biên lai" for cash, "Biên lai chuyển khoản" for a transfer (Figma BH06, BH06QR)', () => {
  assert.equal(view.receiptTitleKey('CASH'), 'receipt.title');
  assert.equal(view.receiptTitleKey('BANK_TRANSFER'), 'receipt.titleTransfer');
  assert.equal(view.receiptTitleKey(null), 'receipt.title');
});

test('B3 (PR #15): BH05Reconcile opens on the active collection in reconciliation, else on the first unresolved one', () => {
  const unresolved = (id: number, reason: 'ORDER_UPDATE_FAILED' | 'LATE_PAYMENT') => ({ id, code: `GD00${id}`, method: 'CASH' as const, amount: 1_000, reconciliationReason: reason });
  assert.equal(view.reconcileTarget({ activePayment: null, unresolvedPayments: [] }), null);
  assert.equal(view.reconcileTarget({ activePayment: { id: 3, code: 'GD003', status: 'NEEDS_RECONCILIATION' }, unresolvedPayments: [unresolved(3, 'ORDER_UPDATE_FAILED'), unresolved(5, 'LATE_PAYMENT')] }), 3);
  assert.equal(view.reconcileTarget({ activePayment: { id: 6, code: 'GD006', status: 'PENDING' }, unresolvedPayments: [unresolved(5, 'LATE_PAYMENT')] }), 5);
  assert.equal(view.reconcileTarget(undefined), null);
});

test('P11 (PR #15 B3): a settling QR stays watched until its result is shown, even when the summary moves to another collection', () => {
  const qrB = { id: 6, code: 'GD006', status: 'PENDING' as const };
  const lateA = { id: 5, code: 'GD005', status: 'NEEDS_RECONCILIATION' as const };
  // BH05 watches B and the poll has seen it pending.
  let watch = view.followSummary(view.noWatch, { activePayment: qrB });
  assert.deepEqual(watch, { id: 6, lastStatus: null });
  let step = view.observePayment(watch, { id: 6, status: 'PENDING' });
  assert.equal(step.settled, false);
  watch = step.watch;
  // B is confirmed; the summary refreshes before the poll and now names A.
  watch = view.followSummary(watch, { activePayment: lateA });
  assert.deepEqual(watch, { id: 6, lastStatus: 'PENDING' }, 'B is still the watched collection');
  assert.equal(view.watchedPaymentId(6, { activePayment: lateA }, true), 6);
  // The poll then reports B confirmed: its outcome is shown (BH06), and only then does BH05 follow A.
  step = view.observePayment(watch, { id: 6, status: 'CONFIRMED' });
  assert.equal(step.settled, true);
  watch = step.watch;
  assert.deepEqual(view.observePayment(watch, { id: 6, status: 'CONFIRMED' }).settled, false, 'shown once');
  assert.deepEqual(view.followSummary(watch, { activePayment: lateA }), { id: 5, lastStatus: null });
});

test('P11 (PR #15 B3): a detail of another collection is ignored, and a watch never seen pending follows the summary', () => {
  const watch = { id: 6, lastStatus: null };
  assert.deepEqual(view.observePayment(watch, { id: 5, status: 'CONFIRMED' }), { watch, settled: false });
  assert.deepEqual(view.followSummary(watch, { activePayment: { id: 7, code: 'GD007', status: 'PENDING' } }), { id: 7, lastStatus: null });
  const reconciled = view.observePayment({ id: 6, lastStatus: 'PENDING' }, { id: 6, status: 'NEEDS_RECONCILIATION' });
  assert.deepEqual(reconciled, { watch: { id: 6, lastStatus: 'NEEDS_RECONCILIATION' }, settled: true });
  const cancelled = view.observePayment({ id: 6, lastStatus: 'PENDING' }, { id: 6, status: 'CANCELLED' });
  assert.deepEqual(cancelled, { watch: { id: 6, lastStatus: 'CANCELLED' }, settled: true });
});
