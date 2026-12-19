import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { resetFixtureBackend } = await import('../src/features/room-bookings/api/fixture-backend.ts');
const { getOrder, getServiceContexts } = await import('../src/features/orders/api/orders.api.ts');
const { getRoomRental } = await import('../src/features/room-bookings/api/staff-room-rentals.api.ts');
const { getRoomSchedule } = await import('../src/features/room-bookings/api/staff-room-bookings.api.ts');
const { parseTime, toInstant } = await import('../src/features/room-bookings/room-schedule.ts');
const api = await import('../src/features/payments/api/payments.api.ts');
const queries = await import('../src/features/payments/api/payments.queries.ts');
const { PaymentError } = await import('../src/features/payments/api/payment-error.ts');
const { readFixturePaymentFlag, fixturePaymentStorageKey } = await import('../src/features/payments/fixtures/payment.fixture.ts');
const { ApiError } = await import('../src/shared/api/api-error.ts');

const today = '2026-12-05';
const at = (time: string) => toInstant(today, parseTime(time));

async function seededTables() {
  const contexts = await getServiceContexts();
  const open = (code: string) => contexts.tables.find((table) => table.code === code)!.openOrder!.id;
  return { b01: open('B01'), b08: open('B08') };
}

test('every payment and receipt endpoint resolves to parsed data through the shared fixture', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const { b01, b08 } = await seededTables();
  const summary = await api.getPaymentSummary(b01);
  assert.deepEqual([summary.paymentState, summary.allowedActions, summary.surcharges.length], ['UNPAID', ['PAY_CASH', 'PAY_QR'], 1]);
  const qr = await api.requestQr(b01, { expectedAmount: summary.amounts.due, requestId: 'api-qr' });
  assert.equal((await api.getPayment(qr.payment.id)).payment.status, 'PENDING');
  assert.equal((await getOrder(b01)).paymentState, 'AWAITING_BANK');
  await api.simulateBankEvent(b01, 'EXACT');
  const paid = await api.getPayment(qr.payment.id);
  assert.deepEqual([paid.payment.status, paid.summary.paymentState], ['CONFIRMED', 'PAID']);
  const receipt = await api.issueReceipt(qr.payment.id, { channel: 'VIEW', requestId: 'api-receipt' });
  assert.equal((await api.getOrderReceipt(b01))?.code, receipt.receipt.code);

  // The seeded 4a sample: a cash collection in reconciliation that a recheck settles.
  const reconcile = await api.getPaymentSummary(b08);
  assert.deepEqual([reconcile.paymentState, reconcile.activePayment?.status], ['NEEDS_RECONCILIATION', 'NEEDS_RECONCILIATION']);
  const settled = await api.recheckPayment(reconcile.activePayment!.id, { requestId: 'api-recheck' });
  assert.equal(settled.summary.paymentState, 'PAID');

  // The seeded checked-out unpaid rental (P04) is paid from BH05 and BH10 sees it.
  const schedule = await getRoomSchedule({ date: today, guestCount: 1, pageSize: 50 });
  const p04 = schedule.items.find((room) => room.code === 'P04')!.busyIntervals[0].rentalId!;
  const rental = await getRoomRental(p04);
  assert.ok(rental.allowedActions.includes('PAY'));
  const rentalSummary = await api.getPaymentSummary(rental.order!.id);
  await api.payCash(rental.order!.id, { expectedAmount: rentalSummary.amounts.due, cashReceived: rentalSummary.amounts.due, requestId: 'api-cash' });
  assert.deepEqual((await getRoomRental(p04)).readyBlockers, []);

  const another = await api.getPaymentSummary((await getServiceContexts()).tables.find((table) => table.code === 'B04')!.openOrder!.id);
  const pending = await api.requestQr(another.order.id, { expectedAmount: another.amounts.due, requestId: 'api-qr-2' });
  assert.equal((await api.cancelPayment(pending.payment.id, { requestId: 'api-cancel' })).payment.status, 'CANCELLED');
  await assert.rejects(api.getPayment(999), (error: unknown) => error instanceof PaymentError && error.code === 'PAYMENT_NOT_FOUND');
});

test('the seed has a paid order with a receipt to reprint', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const b20 = (await getServiceContexts()).tables.find((table) => table.code === 'B20')!;
  assert.equal(b20.openOrder, null); // paid orders are not the table's open order
  const ids = Array.from({ length: 12 }, (_, index) => index + 1);
  const paidOrder = (await Promise.all(ids.map((id) => getOrder(id).catch(() => null)))).find((order) => order?.table?.code === 'B20')!;
  assert.equal(paidOrder.paymentState, 'PAID');
  const receipt = await api.getOrderReceipt(paidOrder.id);
  assert.equal(receipt?.code, 'BL001');
  assert.equal(receipt?.order.table?.code, 'B20');
});

test('payment reads honour an aborted signal', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(api.getPaymentSummary(1, controller.signal), { name: 'AbortError' });
  await assert.rejects(api.getPayment(1, controller.signal), { name: 'AbortError' });
  await assert.rejects(api.getOrderReceipt(1, controller.signal), { name: 'AbortError' });
});

test('payment query keys are private and include every input; a pending QR polls in the background every 3 s', () => {
  assert.deepEqual(queries.paymentKeys.summary(3), ['private', 'payments', 'summary', 3]);
  assert.deepEqual(queries.paymentKeys.payment(4), ['private', 'payments', 'detail', 4]);
  assert.deepEqual(queries.paymentKeys.receipt(3), ['private', 'payments', 'receipt', 3]);
  const options = queries.paymentQueryOptions(4);
  assert.equal(options.refetchIntervalInBackground, true);
  const interval = options.refetchInterval as (query: { state: { data?: { payment: { status: string } } } }) => number | false;
  assert.equal(interval({ state: { data: { payment: { status: 'PENDING' } } } }), 3_000);
  for (const status of ['CONFIRMED', 'NEEDS_RECONCILIATION', 'CANCELLED']) assert.equal(interval({ state: { data: { payment: { status } } } }), false);
  assert.equal(interval({ state: {} }), false);
  assert.equal(queries.paymentPollInterval({ status: 'PENDING' }), 3_000);
  assert.equal(queries.paymentSummaryQueryOptions(3).staleTime, 0);
});

test('payment error codes map to keys of the payments namespace and to the data they make stale', () => {
  assert.equal(queries.paymentErrorKey(new PaymentError(409, 'CASH_INSUFFICIENT', { due: 1 })), 'apiErrors.CASH_INSUFFICIENT');
  assert.equal(queries.paymentErrorKey(new ApiError(500, 'WHATEVER')), 'apiErrors.generic');
  assert.equal(queries.paymentErrorKey(new Error('network')), 'apiErrors.generic');
  assert.deepEqual(queries.paymentStaleData('SHIFT_NOT_OPEN'), ['summary', 'shift']);
  assert.deepEqual(queries.paymentStaleData('PAYMENT_ALREADY_SETTLED'), ['summary', 'payment']);
  assert.deepEqual(queries.paymentStaleData('CASH_INSUFFICIENT'), []);
  assert.equal(queries.retryReceiptOnce(0, new Error('network')), true);
  assert.equal(queries.retryReceiptOnce(1, new Error('network')), false);
  assert.equal(queries.retryReceiptOnce(0, new ApiError(502, 'EMAIL_DELIVERY_FAILED')), false);
});

test('the 4a demo flag is read once: on and cleared, missing off, a storage error off', () => {
  const store = new Map<string, string>([[fixturePaymentStorageKey, 'fail-after-collect']]);
  const storage = { getItem: (key: string) => store.get(key) ?? null, removeItem: (key: string) => { store.delete(key); } };
  assert.equal(readFixturePaymentFlag(() => storage), true);
  assert.equal(store.has(fixturePaymentStorageKey), false);
  assert.equal(readFixturePaymentFlag(() => storage), false);
  assert.equal(readFixturePaymentFlag(() => undefined), false);
  assert.equal(readFixturePaymentFlag(() => { throw new Error('blocked'); }), false);
  assert.equal(api.paymentDemoEnabled, true);
});
