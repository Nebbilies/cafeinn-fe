import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { setupPayments } = await import('./support/payment-fixture.ts');

type Env = ReturnType<typeof setupPayments>;

/** A table order with a pending QR, and the webhook body that pays it exactly. */
function pendingQr(env: Env, tableId = 1) {
  const order = env.tableOrder(tableId);
  const { payment, qr } = env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
  return { order, payment, transfer: (bankTxnId: string, amount = qr.amount, content = qr.transferContent) => ({ bankTxnId, content, amount }) };
}

const confirmedCount = (env: Env, orderId: number) => env.state.paymentsOf(orderId).filter((payment) => payment.status === 'CONFIRMED').length;

test('P10 an exact transfer confirms the request, stores the bank reference and pays the order; the same transaction again changes nothing', () => {
  const env = setupPayments();
  const { order, payment, transfer } = pendingQr(env);
  assert.deepEqual(env.bank.receiveTransfer(transfer('FT1')), { outcome: 'CONFIRMED', paymentId: payment.id });
  const detail = env.payments.getPayment(payment.id);
  assert.deepEqual([detail.payment.status, detail.payment.bankReference, detail.summary.paymentState, detail.qr], ['CONFIRMED', 'FT1', 'PAID', null]);
  assert.deepEqual(env.state.allocations.map((item) => item.amount), [115_000]);
  const before = JSON.stringify([env.state.payments, env.room.orders, env.state.allocations]);
  assert.deepEqual(env.bank.receiveTransfer(transfer('FT1')), { outcome: 'DUPLICATE', paymentId: payment.id });
  assert.equal(JSON.stringify([env.state.payments, env.room.orders, env.state.allocations]), before);
  assert.equal(env.pos.findOrder(order.id)!.status, 'PAID');
});

test('P10 a different amount, unknown content or an invalid source goes to reconciliation and never pays the order', () => {
  const env = setupPayments();
  const { order, payment, transfer } = pendingQr(env);
  env.bank.receiveTransfer(transfer('FT2', 100_000));
  const mismatch = env.payments.getPayment(payment.id).payment;
  assert.deepEqual([mismatch.status, mismatch.reconciliationReason, mismatch.reportedAmount, mismatch.bankReference], ['NEEDS_RECONCILIATION', 'AMOUNT_MISMATCH', 100_000, 'FT2']);
  assert.deepEqual([env.pos.findOrder(order.id)!.status, env.payments.getPaymentSummary(order.id).paymentState], ['OPEN', 'NEEDS_RECONCILIATION']);

  const other = pendingQr(env, 2);
  const unknown = env.bank.receiveTransfer(other.transfer('FT3', 115_000, 'CAFEINN DH999'));
  const forged = env.bank.receiveTransfer({ ...other.transfer('FT4'), signatureValid: false });
  const records = [unknown, forged].map(({ paymentId }) => env.state.findPayment(paymentId)!);
  assert.deepEqual(records.map((item) => [item.status, item.reconciliationReason, item.orderId]), [
    ['NEEDS_RECONCILIATION', 'REFERENCE_MISMATCH', null], ['NEEDS_RECONCILIATION', 'SOURCE_INVALID', null],
  ]);
  // The real request is still waiting; a forged webhook does not touch it.
  assert.equal(env.payments.getPayment(other.payment.id).payment.status, 'PENDING');
  assert.ok(env.state.audit.filter((entry) => entry.action === 'PAYMENT_MISMATCH').length >= 3);
});

test('P7 a transfer recorded while the order update fails keeps the money on the receiving shift in reconciliation', () => {
  const env = setupPayments();
  const { order, payment } = pendingQr(env);
  env.bank.simulateBankEvent(order.id, 'ORDER_UPDATE_FAILED');
  const detail = env.payments.getPayment(payment.id);
  assert.deepEqual([detail.payment.status, detail.payment.reconciliationReason, detail.payment.shift.id, detail.summary.order.status], ['NEEDS_RECONCILIATION', 'ORDER_UPDATE_FAILED', 1, 'OPEN']);
  assert.equal(env.state.failures.nextSettlement, false);
});

test('an exact QR transfer waits for reconciliation if the order amount changed after QR creation', () => {
  const env = setupPayments();
  const { order, payment, transfer } = pendingQr(env);
  env.pos.surcharges.push({ id: env.pos.takeSurchargeId(), orderId: order.id, label: 'Acoustic', unitPrice: 30_000, quantity: 1 });
  assert.equal(env.bank.receiveTransfer(transfer('FT-stale')).outcome, 'NEEDS_RECONCILIATION');
  const detail = env.payments.getPayment(payment.id);
  assert.deepEqual(
    [detail.payment.reconciliationReason, detail.payment.reportedAmount, detail.payment.bankReference, detail.summary.amounts.due],
    ['AMOUNT_MISMATCH', 115_000, 'FT-stale', 145_000],
  );
  assert.deepEqual([detail.summary.order.status, env.state.allocations.length], ['OPEN', 0]);
  assert.equal(env.bank.receiveTransfer(transfer('FT-stale')).outcome, 'DUPLICATE');
  assert.equal(env.state.paymentsOf(order.id).length, 1);
});

test('D19/D20 a transfer after cancelling the QR goes to reconciliation as a late payment; the order is not paid by it', () => {
  const env = setupPayments();
  const { order, payment } = pendingQr(env);
  env.payments.cancelPayment(payment.id, { requestId: env.id() });
  const late = env.bank.simulateBankEvent(order.id, 'LATE')!;
  const record = env.state.findPayment(late.paymentId)!;
  assert.notEqual(record.id, payment.id);
  assert.deepEqual([record.status, record.reconciliationReason, record.orderId, record.amount], ['NEEDS_RECONCILIATION', 'LATE_PAYMENT', order.id, 115_000]);
  assert.deepEqual([env.pos.findOrder(order.id)!.status, env.payments.getPayment(payment.id).payment.status], ['OPEN', 'CANCELLED']);
});

test('D19/D20 a transfer after the order was paid in cash keeps the order paid once and records the money for reconciliation', () => {
  const env = setupPayments();
  const { order, payment } = pendingQr(env);
  env.payments.cancelPayment(payment.id, { requestId: env.id() });
  env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 200_000, requestId: env.id() });
  const paidBefore = env.pos.findOrder(order.id)!.paidAmount;
  const late = env.bank.simulateBankEvent(order.id, 'LATE')!;
  assert.equal(late.outcome, 'NEEDS_RECONCILIATION');
  const summary = env.payments.getPaymentSummary(order.id);
  assert.deepEqual([summary.paymentState, env.pos.findOrder(order.id)!.paidAmount, confirmedCount(env, order.id)], ['PAID', paidBefore, 1]);
  assert.deepEqual(summary.activePayment, { id: late.paymentId, code: `GD00${late.paymentId}`, status: 'NEEDS_RECONCILIATION' });
  assert.equal(env.state.findPayment(late.paymentId)!.reconciliationReason, 'LATE_PAYMENT');
});

test('D19 a valid transfer with no open shift waits in reconciliation on the creating shift', () => {
  const env = setupPayments();
  const { order, payment } = pendingQr(env);
  env.bank.simulateBankEvent(order.id, 'NO_OPEN_SHIFT');
  const detail = env.payments.getPayment(payment.id).payment;
  assert.deepEqual([detail.status, detail.reconciliationReason, detail.shift.id, env.pos.shift.current], ['NEEDS_RECONCILIATION', 'NO_OPEN_SHIFT', 1, null]);
});

test('P13 a QR created in shift 1 and confirmed after shift 2 opened belongs to shift 2; a confirmed collection keeps its shift', () => {
  const env = setupPayments();
  const cash = env.tableOrder(2);
  const paidInCash = env.payments.payCash(cash.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }).payment;
  const { order, payment } = pendingQr(env);
  env.openShift(2);
  env.bank.simulateBankEvent(order.id, 'EXACT');
  assert.deepEqual(env.payments.getPayment(payment.id).payment.shift, { id: 2, code: 'Ca 02' });
  assert.deepEqual(env.payments.getPayment(paidInCash.id).payment.shift.id, 1);
});

test('policy: after every scenario each order has at most one confirmed collection and every transfer is confirmed or in reconciliation', () => {
  const env = setupPayments();
  const scenarios: Array<(tableId: number) => void> = [
    (tableId) => { const { order } = pendingQr(env, tableId); env.bank.simulateBankEvent(order.id, 'EXACT'); env.bank.simulateBankEvent(order.id, 'DUPLICATE'); env.bank.simulateBankEvent(order.id, 'LATE'); },
    (tableId) => { const { order } = pendingQr(env, tableId); env.bank.simulateBankEvent(order.id, 'WRONG_AMOUNT'); env.bank.simulateBankEvent(order.id, 'LATE'); },
    (tableId) => { const { order, payment } = pendingQr(env, tableId); env.payments.cancelPayment(payment.id, { requestId: env.id() }); env.bank.simulateBankEvent(order.id, 'LATE'); },
    (tableId) => { const { order } = pendingQr(env, tableId); env.bank.simulateBankEvent(order.id, 'NO_OPEN_SHIFT'); env.bank.simulateBankEvent(order.id, 'REOPEN_SHIFT'); env.bank.simulateBankEvent(order.id, 'LATE'); },
    (tableId) => { const { order } = pendingQr(env, tableId); env.bank.simulateBankEvent(order.id, 'ORDER_UPDATE_FAILED'); },
  ];
  scenarios.forEach((run, index) => run(index + 1));
  for (const order of env.room.orders) assert.ok(confirmedCount(env, order.id) <= 1, `order ${order.id}`);
  for (const transactionPayment of env.state.bankTransactions.values()) {
    assert.ok(['CONFIRMED', 'NEEDS_RECONCILIATION'].includes(env.state.findPayment(transactionPayment)!.status));
  }
  assert.equal(env.state.bankTransactions.size, 8);
});

test('B3 (PR #15): a late transfer after a 4a collection leaves the 4a collection active and rechecked on its own', () => {
  const env = setupPayments();
  const { order, payment: qr } = pendingQr(env);
  env.payments.cancelPayment(qr.id, { requestId: env.id() });
  env.flag.value = true;
  const failed = env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }).payment;
  assert.equal(failed.reconciliationReason, 'ORDER_UPDATE_FAILED');
  const late = env.bank.simulateBankEvent(order.id, 'LATE')!;
  const summary = env.payments.getPaymentSummary(order.id);
  assert.deepEqual(summary.activePayment, { id: failed.id, code: failed.code, status: 'NEEDS_RECONCILIATION' });
  assert.deepEqual(summary.unresolvedPayments.map((item) => [item.id, item.method, item.amount, item.reconciliationReason]), [
    [failed.id, 'CASH', 115_000, 'ORDER_UPDATE_FAILED'],
    [late.paymentId, 'BANK_TRANSFER', 115_000, 'LATE_PAYMENT'],
  ]);
  const settled = env.payments.recheckPayment(failed.id, { requestId: env.id() });
  assert.deepEqual([settled.payment.status, settled.summary.paymentState, confirmedCount(env, order.id)], ['CONFIRMED', 'PAID', 1]);
  // The late transfer stays a record of its own, still to be handled (BL-062).
  assert.deepEqual(settled.summary.unresolvedPayments.map((item) => [item.id, item.reconciliationReason]), [[late.paymentId, 'LATE_PAYMENT']]);
  assert.equal(settled.summary.activePayment?.id, late.paymentId);
});

test('B3 (PR #15): while a new QR is pending, a late transfer for the cancelled one never replaces it', () => {
  const env = setupPayments();
  const first = pendingQr(env);
  env.payments.cancelPayment(first.payment.id, { requestId: env.id() });
  const second = env.payments.requestQr(first.order.id, { expectedAmount: 115_000, requestId: env.id() });
  const late = env.bank.receiveTransfer(first.transfer('FT-LATE'));
  assert.equal(env.state.findPayment(late.paymentId)!.reconciliationReason, 'LATE_PAYMENT');
  const summary = env.payments.getPaymentSummary(first.order.id);
  assert.equal(summary.paymentState, 'AWAITING_BANK');
  assert.deepEqual(summary.activePayment, { id: second.payment.id, code: second.payment.code, status: 'PENDING' });
  assert.deepEqual(summary.unresolvedPayments.map((item) => item.id), [late.paymentId]);
  const detail = env.payments.getPayment(second.payment.id);
  assert.deepEqual([detail.payment.status, detail.qr?.transferContent], ['PENDING', second.qr.transferContent]);
  assert.equal(env.payments.cancelPayment(second.payment.id, { requestId: env.id() }).payment.status, 'CANCELLED');
});
