import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { setupPayments, dump, rejects } = await import('./support/payment-fixture.ts');
const { receiptResultSchema, receiptSchema } = await import('../src/features/payments/schemas/payment.schema.ts');

type Env = ReturnType<typeof setupPayments>;

function paidInCash(env: Env, tableId = 1) {
  const order = env.tableOrder(tableId, true);
  return env.payments.payCash(order.id, { expectedAmount: 175_000, cashReceived: 200_000, requestId: env.id() });
}

test('R1 a receipt needs a confirmed collection: pending, reconciliation and cancelled are refused without writing', () => {
  const env = setupPayments('10:00', { failFlag: true });
  const failed = env.payments.payCash(env.tableOrder(1).id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() });
  const pending = env.payments.requestQr(env.tableOrder(2).id, { expectedAmount: 115_000, requestId: env.id() });
  const cancelledOrder = env.tableOrder(3);
  const cancelled = env.payments.requestQr(cancelledOrder.id, { expectedAmount: 115_000, requestId: env.id() });
  env.payments.cancelPayment(cancelled.payment.id, { requestId: env.id() });
  const before = dump(env);
  for (const payment of [failed.payment, pending.payment, cancelled.payment]) {
    rejects(() => env.receipts.issueReceipt(payment.id, { channel: 'VIEW', requestId: env.id() }), 'RECEIPT_NOT_ALLOWED');
  }
  rejects(() => env.receipts.issueReceipt(999, { channel: 'VIEW', requestId: env.id() }), 'PAYMENT_NOT_FOUND');
  assert.equal(dump(env), before);
  assert.equal(env.receipts.getOrderReceipt(cancelledOrder.id), null);
});

test('R2 the first issue creates the receipt; every later channel reuses it and creates no collection or allocation', () => {
  const env = setupPayments();
  const { payment, summary } = paidInCash(env);
  const first = receiptResultSchema.parse(env.receipts.issueReceipt(payment.id, { channel: 'VIEW', requestId: env.id() }));
  assert.deepEqual([first.receipt.code, first.firstIssue], ['BL001', true]);
  const counts = () => JSON.stringify([env.state.payments, env.state.allocations, env.state.receipts.length, env.room.orders]);
  const before = counts();
  for (const channel of ['PRINT', 'EMAIL', 'VIEW'] as const) {
    const again = env.receipts.issueReceipt(payment.id, { channel, email: channel === 'EMAIL' ? 'khach@example.com' : undefined, requestId: env.id() });
    assert.deepEqual([again.receipt.id, again.receipt.code, again.firstIssue], [first.receipt.id, 'BL001', false]);
  }
  assert.equal(counts(), before);
  assert.deepEqual(env.state.receipts[0].deliveries.map((delivery) => delivery.channel), ['VIEW', 'PRINT', 'EMAIL', 'VIEW']);
  assert.deepEqual(env.state.audit.filter((entry) => entry.action.startsWith('RECEIPT')).map((entry) => entry.action), ['RECEIPT_ISSUED', 'RECEIPT_REPRINTED', 'RECEIPT_REPRINTED', 'RECEIPT_REPRINTED']);
  // A repeated request id returns the stored response.
  const requestId = env.id();
  const stored = env.receipts.issueReceipt(payment.id, { channel: 'PRINT', requestId });
  assert.deepEqual(env.receipts.issueReceipt(payment.id, { channel: 'PRINT', requestId }), stored);
  assert.equal(env.state.receipts[0].deliveries.length, 5);
  assert.equal(env.payments.getPaymentSummary(summary.order.id).lastPayment?.receiptId, first.receipt.id);
});

test('R3 the receipt holds the sources, subtotals, method, amount received, change, shift and issue time', () => {
  const env = setupPayments();
  const { payment } = paidInCash(env);
  const { receipt } = env.receipts.issueReceipt(payment.id, { channel: 'VIEW', requestId: env.id() });
  receiptSchema.parse(receipt);
  assert.deepEqual(receipt.items.map((item) => [item.name, item.quantity, item.amount]), [['Cà phê sữa', 2, 70_000], ['Trà đào', 1, 45_000]]);
  assert.deepEqual(receipt.surcharges.map((item) => item.amount), [60_000]);
  assert.deepEqual(receipt.amounts, { items: 115_000, surcharges: 60_000, roomCharge: 0, total: 175_000 });
  assert.deepEqual([receipt.method, receipt.amountReceived, receipt.change, receipt.bankReference, receipt.shift.code], ['CASH', 200_000, 25_000, null, 'Ca 01']);
  assert.equal(receipt.issuedAt, env.room.nowIso());
  assert.deepEqual(receipt.order.table, { id: 1, code: 'B01' });

  const transfer = env.tableOrder(2);
  env.payments.requestQr(transfer.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.simulateBankEvent(transfer.id, 'EXACT');
  const paid = env.payments.getPaymentSummary(transfer.id).lastPayment!;
  const bank = env.receipts.issueReceipt(paid.id, { channel: 'VIEW', requestId: env.id() }).receipt;
  assert.deepEqual([bank.method, bank.amountReceived, bank.change, bank.bankReference], ['BANK_TRANSFER', 115_000, 0, 'FT000001']);
});

test('R4/R6 a failed email keeps the receipt and the retry with another address succeeds; invalid addresses are refused', () => {
  const env = setupPayments();
  const { payment } = paidInCash(env);
  assert.throws(
    () => env.receipts.issueReceipt(payment.id, { channel: 'EMAIL', email: 'khach@fail.test', requestId: env.id() }),
    (error: unknown) => (error as { code: string; receiptId?: number }).code === 'EMAIL_DELIVERY_FAILED' && (error as { receiptId?: number }).receiptId === 1,
  );
  assert.equal(env.state.receipts.length, 1);
  const retry = env.receipts.issueReceipt(payment.id, { channel: 'EMAIL', email: 'khach@example.com', requestId: env.id() });
  assert.deepEqual([retry.receipt.code, retry.firstIssue], ['BL001', false]);
  const before = dump(env);
  for (const email of [undefined, '', 'not-an-email', `${'a'.repeat(95)}@example.com`]) {
    rejects(() => env.receipts.issueReceipt(payment.id, { channel: 'EMAIL', email, requestId: env.id() }), 'INVALID_EMAIL');
  }
  assert.equal(dump(env), before);
});

test('R5 a print request is recorded as a delivery of the same receipt; reading the order receipt never issues one', () => {
  const env = setupPayments();
  const { payment, summary } = paidInCash(env);
  assert.equal(env.receipts.getOrderReceipt(summary.order.id), null);
  assert.equal(env.state.receipts.length, 0);
  const printed = env.receipts.issueReceipt(payment.id, { channel: 'PRINT', requestId: env.id() });
  assert.deepEqual([printed.firstIssue, env.state.receipts[0].deliveries], [true, [{ channel: 'PRINT', at: env.room.nowIso(), delivered: true }]]);
  assert.equal(env.receipts.getOrderReceipt(summary.order.id)?.code, 'BL001');
  rejects(() => env.receipts.issueReceipt(payment.id, { channel: 'FAX' as never, requestId: env.id() }), 'VALIDATION_ERROR');
});

test('B5 (PR #15) R2: a receipt keeps the content of its first issue; a room move after payment changes neither reads nor reprints', async () => {
  const { rentalSeed } = await import('./support/payment-fixture.ts');
  const env = setupPayments('10:00', { seed: { rentals: [rentalSeed({ id: 1 })], orders: [] } });
  const placed = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Cà phê sữa')], requestId: env.id() });
  const { payment } = env.payments.payCash(placed.order.id, { expectedAmount: 35_000, cashReceived: 50_000, requestId: env.id() });
  const issued = env.receipts.issueReceipt(payment.id, { channel: 'VIEW', requestId: env.id() }).receipt;
  assert.equal(issued.order.rental?.id, 1);

  const target = env.rentals.moveOptions(1).rooms.find((room) => room.available)!;
  env.set('10:30');
  env.rentals.moveRental(1, { roomId: target.id });
  const afterMove = env.payments.getPaymentSummary(placed.order.id);
  assert.notDeepEqual([afterMove.order, afterMove.roomCharges], [issued.order, issued.roomCharges], 'the move changes what the order reads');

  assert.deepEqual(env.receipts.getOrderReceipt(placed.order.id), issued);
  const printed = env.receipts.issueReceipt(payment.id, { channel: 'PRINT', requestId: env.id() });
  assert.deepEqual([printed.firstIssue, printed.receipt], [false, issued]);
  assert.deepEqual(env.state.receipts[0].deliveries.map((item) => item.channel), ['VIEW', 'PRINT']);
});
