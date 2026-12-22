import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const view = await import('../src/features/payments/payment-view.ts');
const { paymentPollInterval } = await import('../src/features/payments/api/payments.queries.ts');
const { entryHref } = await import('../src/features/shifts/shift-view.ts');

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

test('pasted cash only accepts integer amounts with consistent thousands grouping', () => {
  for (const value of ['250000', '250.000', '250,000', ' 250 000 ₫ ', '250\u202f000', '250\u00a0000']) {
    assert.equal(view.parsePastedCashInput(value), 250_000, value);
  }
  for (const value of ['250.000,00', '250,000.00', '250,00', '1 00 000', '1.000,000', '₫200000', '1'.repeat(13)]) {
    assert.equal(view.parsePastedCashInput(value), null, value);
  }
  assert.equal(view.parseCashInput('250.0000'), 2_500_000);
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
  assert.deepEqual(view.parsePaymentEntry(params('order=3&paymentId=5')), { orderId: 3, receipt: false, from: null, paymentId: 5 });
  assert.deepEqual(view.parsePaymentEntry(params('order=3&paymentId=invalid')), { orderId: 3, receipt: false, from: null, paymentId: null });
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
  assert.equal(view.returnPath({ from: null }, table, true, true), '/portal/sales?table=1');
  assert.equal(view.returnPath({ from: null }, takeaway, true, true), '/portal/sales?order=9');
});

test('N16: Back and receipt completion share a source-compatible destination for fixture room orders', () => {
  const roomInUse = { order: order({ serviceType: 'STUDY_ROOM', rental: { id: 7 } }), roomCharges: [] };
  const roomOut = { ...roomInUse, roomCharges: [{ rentalId: 7 }] } as never;
  const backlogHref = entryHref({ kind: 'PAYMENT', order: { id: 3 }, targetId: 9 } as never);
  const backlog = view.parsePaymentEntry(new URL(backlogHref!, 'https://cafe.example').searchParams)!;
  assert.equal(backlog.paymentId, 9);
  const receipt = view.parsePaymentEntry(params('order=3&from=rental&receipt=1&state=PAID&q=cafe&page=2'))!;
  assert.equal(receipt.receipt, true);

  for (const liveRooms of [false, true]) {
    for (const liveOrders of [false, true]) {
      const inUse = liveOrders ? '/portal/sales' : '/portal/sales?rental=7';
      const checkedOut = !liveOrders && !liveRooms ? '/portal/study-room-bookings?rental=7' : inUse;
      assert.equal(view.returnPath(backlog, roomInUse, liveRooms, liveOrders), inUse);
      assert.equal(view.returnPath(backlog, roomOut, liveRooms, liveOrders), checkedOut);
      const receiptTarget = liveOrders ? '/portal/sales?state=PAID&q=cafe&page=2'
        : liveRooms ? '/portal/sales?rental=7&state=PAID&q=cafe&page=2' : '/portal/study-room-bookings?rental=7';
      for (const summary of [roomInUse, roomOut]) {
        assert.equal(view.returnPath(receipt, summary, liveRooms, liveOrders), receiptTarget);
      }
    }
  }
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

test('handover opens the selected transaction of the order, with no fallback for a stale link', () => {
  const summary = {
    activePayment: { id: 4, code: 'GD004', status: 'NEEDS_RECONCILIATION' as const },
    unresolvedPayments: [
      { id: 4, code: 'GD004', method: 'BANK_TRANSFER' as const, amount: 129_000, reconciliationReason: 'ORDER_UPDATE_FAILED' as const },
      { id: 5, code: 'GD005', method: 'BANK_TRANSFER' as const, amount: 129_000, reconciliationReason: 'LATE_PAYMENT' as const },
    ],
  };
  assert.equal(view.reconcileTarget(summary), 4);
  assert.equal(view.handoverPaymentState(5, summary), 'reconcile');
  assert.equal(view.handoverPaymentState(5, { ...summary, unresolvedPayments: summary.unresolvedPayments.slice(0, 1) }), 'unavailable');
  assert.equal(view.handoverPaymentState(99, summary), 'unavailable');
  assert.equal(view.handoverPaymentState(null, summary), 'unavailable');
  assert.equal(view.handoverPaymentState(6, { ...summary, activePayment: { id: 6, code: 'GD006', status: 'PENDING' } }), 'pending');
});

// P11 (PR #15 B3): what BH05 watches and when it shows a result, driven by events in order. A summary
// names the active collection; a detail is a polled GET /payments/:id kept in the query cache. After
// each event the page renders until stable: it follows the summary and observes the cached detail of
// the watched collection, as `payment-page.tsx` does.
type Status = 'PENDING' | 'CONFIRMED' | 'NEEDS_RECONCILIATION' | 'CANCELLED';
type WatchEvent = { summary: { id: number; status: 'PENDING' | 'NEEDS_RECONCILIATION' } | null } | { detail: { id: number; status: Status } };
const A = 5;
const B = 6;
const summaryOf = (id: number, status: 'PENDING' | 'NEEDS_RECONCILIATION') => ({ summary: { id, status } });
const detailOf = (id: number, status: Status) => ({ detail: { id, status } });

function runWatch(events: WatchEvent[]) {
  let watch = view.noWatch;
  let summary: Parameters<typeof view.followSummary>[1];
  const cache = new Map<number, { id: number; status: Status }>();
  const reported: number[] = [];
  const watched: (number | null)[] = [];
  for (const event of events) {
    if ('summary' in event) {
      summary = { activePayment: event.summary && { ...event.summary, code: `GD00${event.summary.id}` } };
    } else {
      cache.set(event.detail.id, event.detail);
    }
    for (let render = 0; ; render += 1) {
      assert.ok(render < 10, 'the page settles');
      const followed = view.followSummary(watch, summary);
      const detail = followed.id === null ? undefined : cache.get(followed.id);
      const step = detail ? view.observePayment(followed, detail) : { watch: followed, settled: false };
      if (step.settled) reported.push(detail!.id);
      if (step.watch === watch) break;
      watch = step.watch;
    }
    watched.push(watch.id);
  }
  return { reported, watched };
}

const watchCases: [string, WatchEvent[], { reported: number[]; watched: (number | null)[] }][] = [
  ['1. the summary names B pending, then A, before the first detail of B (confirmed)',
    [summaryOf(B, 'PENDING'), summaryOf(A, 'NEEDS_RECONCILIATION'), detailOf(B, 'CONFIRMED')],
    { reported: [B], watched: [B, B, A] }],
  ['2. B polled pending, the summary moves to A, then B confirmed (f5a1ab4)',
    [summaryOf(B, 'PENDING'), detailOf(B, 'PENDING'), summaryOf(A, 'NEEDS_RECONCILIATION'), detailOf(B, 'CONFIRMED')],
    { reported: [B], watched: [B, B, B, A] }],
  ['3a. B pending, then its detail says reconciliation',
    [summaryOf(B, 'PENDING'), detailOf(B, 'NEEDS_RECONCILIATION')], { reported: [B], watched: [B, B] }],
  ['3b. B pending, then its detail says cancelled',
    [summaryOf(B, 'PENDING'), detailOf(B, 'CANCELLED')], { reported: [B], watched: [B, B] }],
  ['4. A only ever in reconciliation is never reported',
    [summaryOf(A, 'NEEDS_RECONCILIATION'), detailOf(A, 'NEEDS_RECONCILIATION')], { reported: [], watched: [A, A] }],
  ['5a. BH05 reopened after B was confirmed: the summary no longer names B',
    [{ summary: null }, detailOf(B, 'CONFIRMED')], { reported: [], watched: [null, null] }],
  ['5b. BH05 reopened after B was confirmed, with A in reconciliation',
    [detailOf(B, 'CONFIRMED'), summaryOf(A, 'NEEDS_RECONCILIATION'), detailOf(A, 'NEEDS_RECONCILIATION')], { reported: [], watched: [null, A, A] }],
  ['6. the same confirmed detail twice is reported once',
    [summaryOf(B, 'PENDING'), detailOf(B, 'CONFIRMED'), detailOf(B, 'CONFIRMED')], { reported: [B], watched: [B, B, B] }],
  ['7. a stale summary naming B pending after its result was shown does not report it again',
    [summaryOf(B, 'PENDING'), detailOf(B, 'CONFIRMED'), summaryOf(A, 'NEEDS_RECONCILIATION'), summaryOf(B, 'PENDING')],
    { reported: [B], watched: [B, B, A, B] }],
];

for (const [name, events, expected] of watchCases) {
  test(`P11 (PR #15 B3) watch: ${name}`, () => {
    assert.deepEqual(runWatch(events), expected);
  });
}

test('P11 (PR #15 B3) watch: every sequence of 1–5 distinct A/B events (B pending before final) keeps the two invariants', () => {
  const finals: Status[] = ['CONFIRMED', 'NEEDS_RECONCILIATION', 'CANCELLED'];
  let runs = 0;
  for (const final of finals) {
    const pool: [string, WatchEvent][] = [
      ['S_B', summaryOf(B, 'PENDING')], ['S_A', summaryOf(A, 'NEEDS_RECONCILIATION')], ['S_0', { summary: null }],
      ['D_Bp', detailOf(B, 'PENDING')], ['D_Bf', detailOf(B, final)], ['D_Bf2', detailOf(B, final)], ['D_A', detailOf(A, 'NEEDS_RECONCILIATION')],
    ];
    const orders: [string, WatchEvent][][] = [];
    const extend = (order: [string, WatchEvent][], left: [string, WatchEvent][]) => {
      if (order.length > 0) orders.push(order);
      if (order.length === 5) return;
      left.forEach((item, index) => extend([...order, item], left.filter((_, other) => other !== index)));
    };
    extend([], pool);
    for (const order of orders) {
      const names = order.map(([name]) => name);
      // A collection's own status never goes back: a pending detail of B comes before its final one.
      const pendingAt = names.indexOf('D_Bp');
      if (pendingAt !== -1 && names.some((name, index) => name.startsWith('D_Bf') && index < pendingAt)) continue;
      runs += 1;
      const { reported } = runWatch(order.map(([, event]) => event));
      const label = `${final}: ${names.join(' → ')}`;
      const knownPending = names.includes('S_B');
      const finished = names.includes('D_Bf') || names.includes('D_Bf2');
      // (a) a collection ever known pending with a final result is reported exactly once.
      assert.equal(reported.filter((id) => id === B).length, knownPending && finished ? 1 : 0, label);
      // (b) a collection never known pending is never reported.
      assert.equal(reported.filter((id) => id === A).length, 0, label);
    }
  }
  assert.ok(runs > 5_000, `${runs} orders`);
});

test('a paste into the cash field joins the copied digits with the text around the selection', () => {
  assert.equal(view.pasteCashInput('3', '00.000', 1, 1), 300_000);
  assert.equal(view.pasteCashInput('', '0050000', 0, 0), 50_000);
  assert.equal(view.pasteCashInput('210.000', '300,000 ₫', 0, 7), 300_000);
  assert.equal(view.pasteCashInput('250.000', '3', 0, 1), 350_000);
  for (const pasted of ['0.5', '250,000.00', 'abc', '']) assert.equal(view.pasteCashInput('3', pasted, 1, 1), null, pasted);
  assert.equal(view.pasteCashInput('1', '0'.repeat(12), 1, 1), null);
});
