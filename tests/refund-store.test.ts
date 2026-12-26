import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { setupPayments, rentalSeed, rejects } = await import('./support/payment-fixture.ts');
const { createRefundFixtureState } = await import('../src/features/refunds/api/refund-fixture-state.ts');
const { createRefundStore } = await import('../src/features/refunds/api/refund-store.ts');
const { refundRequestPageSchema, refundRequestSchema, refundSourcesSchema, unresolvedCollectionPageSchema } = await import('../src/features/refunds/schemas/refund.schema.ts');
const { orderSchema } = await import('../src/features/orders/schemas/order.schema.ts');
const { paymentSummarySchema } = await import('../src/features/payments/schemas/payment.schema.ts');
const { shiftCashOf } = await import('../src/features/shifts/api/shift-cash.ts');

// BL-062 refunds (docs/refunds-and-shifts.md, F1–F21, D34): requests hold their amount, approvers
// decide, sales executes in cash or by a transfer whose result is recorded separately.

const requester = { id: 11, name: 'Phạm Gia Minh' };
const approver = { id: 12, name: 'Đỗ Minh Khôi' };
const second = { id: 13, name: 'Ngô Thanh Hằng' };

function setup(options: Parameters<typeof setupPayments>[1] = {}) {
  const who = { value: requester };
  const env = setupPayments('10:00', { ...options, account: () => who.value });
  const refundState = createRefundFixtureState(env.state);
  const refunds = createRefundStore(refundState);
  const as = (account: { id: number; name: string }) => { who.value = account; };
  /** A table order (115 000 items, 60 000 surcharge) paid in cash. */
  const paidOrder = (tableId = 1) => {
    const order = env.tableOrder(tableId, true);
    env.payments.payCash(order.id, { expectedAmount: order.amounts.due, cashReceived: order.amounts.due, requestId: env.id() });
    return env.orders.getOrder(order.id);
  };
  const sources = (orderId: number) => refunds.getRefundSources(orderId).sources;
  const source = (orderId: number, kind: 'ITEMS' | 'SURCHARGE' | 'ROOM_CHARGE') => sources(orderId).find((item) => item.kind === kind)!;
  const create = (orderId: number, kind: 'ITEMS' | 'SURCHARGE' | 'ROOM_CHARGE', amount: number, items: { orderItemId: number; preparedQuantity: number; unpreparedQuantity: number }[] = []) => (
    refunds.createRefundRequest({ target: { kind: 'ALLOCATION', allocationId: source(orderId, kind).allocationId }, amount, items, reason: 'Khách phàn nàn', requestId: env.id() })
  );
  const approve = (id: number) => { as(approver); const result = refunds.approveRefund(id, { basis: 'Đúng quy định', requestId: env.id() }); as(requester); return result; };
  const execute = (id: number, method: 'CASH' | 'BANK_TRANSFER') => refunds.executeRefund(id, { method, requestId: env.id() });
  return { ...env, refundState, refunds, as, paidOrder, sources, source, create, approve, execute };
}

type Env = ReturnType<typeof setup>;
const dump = (env: Env) => JSON.stringify([
  env.room.orders, env.pos.lines, env.state.payments, env.state.allocations, env.state.receipts, env.refundState.requests, env.refundState.transactions, env.pos.shift.shifts,
]);

test('F2/F3 each source shows collected, refunded, held and refundable; invalid amounts change nothing', () => {
  const env = setup();
  const order = env.paidOrder();
  const result = env.refunds.getRefundSources(order.id);
  assert.ok(refundSourcesSchema.safeParse(result).success);
  assert.deepEqual(result.sources.map((item) => [item.kind, item.collected, item.refunded, item.held, item.refundable]), [['ITEMS', 115_000, 0, 0, 115_000], ['SURCHARGE', 60_000, 0, 0, 60_000]]);
  assert.deepEqual(env.source(order.id, 'ITEMS').items.map((item) => [item.name, item.unitPrice, item.preparedAvailable, item.unpreparedAvailable]), [['Cà phê sữa', 35_000, 0, 2], ['Trà đào', 45_000, 0, 1]]);
  const before = dump(env);
  for (const amount of [0, -1, 1.5]) rejects(() => env.create(order.id, 'SURCHARGE', amount), 'INVALID_INPUT');
  rejects(() => env.create(order.id, 'SURCHARGE', 60_001), 'REFUND_AMOUNT_EXCEEDED', { refundable: 60_000 });
  for (const reason of ['', '  ', 'x'.repeat(256)]) {
    rejects(() => env.refunds.createRefundRequest({ target: { kind: 'ALLOCATION', allocationId: env.source(order.id, 'SURCHARGE').allocationId }, amount: 1, items: [], reason, requestId: env.id() }), 'INVALID_INPUT');
  }
  rejects(() => env.refunds.createRefundRequest({ target: { kind: 'ALLOCATION', allocationId: 999 }, amount: 1, items: [], reason: 'x', requestId: env.id() }), 'PAYMENT_NOT_FOUND');
  assert.equal(dump(env), before);
  // A held and a completed request both lower what is left.
  const held = env.create(order.id, 'SURCHARGE', 20_000);
  assert.ok(refundRequestSchema.safeParse(held).success);
  assert.deepEqual([held.status, held.code, held.processing, held.requestedBy, held.source], ['PENDING_APPROVAL', 'YC001', false, requester, { kind: 'SURCHARGE', label: 'Acoustic' }]);
  const done = env.create(order.id, 'SURCHARGE', 10_000);
  env.approve(done.id);
  env.execute(done.id, 'CASH');
  const after = env.source(order.id, 'SURCHARGE');
  assert.deepEqual([after.refunded, after.held, after.refundable], [10_000, 20_000, 30_000]);
  // F1: no open shift is needed to request.
  env.pos.shift.close({ countedCash: 0, explanation: null });
  assert.equal(env.create(order.id, 'SURCHARGE', 30_000).status, 'PENDING_APPROVAL');
  assert.equal(env.source(order.id, 'SURCHARGE').refundable, 0);
});

test('F2 only a paid order has refund sources', () => {
  const env = setup();
  const open = env.tableOrder(2);
  rejects(() => env.refunds.getRefundSources(open.id), 'REFUND_NOT_ALLOWED');
  rejects(() => env.refunds.getRefundSources(999), 'ORDER_NOT_FOUND');
});

test('F4 of two simultaneous requests for the whole amount, the second sees the first one\'s hold', () => {
  const env = setup();
  const order = env.paidOrder();
  const allocationId = env.source(order.id, 'SURCHARGE').allocationId;
  const send = () => env.refunds.createRefundRequest({ target: { kind: 'ALLOCATION', allocationId }, amount: 60_000, items: [], reason: 'x', requestId: env.id() });
  send();
  rejects(send, 'REFUND_AMOUNT_EXCEEDED', { refundable: 0 });
  assert.equal(env.refundState.requests.length, 1);
});

test('F5 chosen units give the amount; held, refunded or cancelled units cannot be chosen again; a free amount has no items', () => {
  const env = setup();
  const placed = env.tableOrder(1, true);
  env.orders.cancelOrderItem(placed.id, placed.items[0].id, { quantity: 1, reason: 'Nhập nhầm', requestId: env.id() }); // 1 coffee left
  env.preparation.prepareItems(placed.id, { operationId: env.id(), lines: [{ orderItemId: placed.items[1].id, quantity: 1 }] }); // tea prepared
  const due = env.orders.getOrder(placed.id).amounts.due;
  env.payments.payCash(placed.id, { expectedAmount: due, cashReceived: due, requestId: env.id() });
  const [coffee, tea] = placed.items;
  assert.deepEqual(env.source(placed.id, 'ITEMS').items.map((item) => [item.preparedAvailable, item.unpreparedAvailable]), [[0, 1], [1, 0]]);
  const before = dump(env);
  rejects(() => env.create(placed.id, 'ITEMS', 70_000, [{ orderItemId: coffee.id, preparedQuantity: 0, unpreparedQuantity: 2 }]), 'REFUND_ITEMS_UNAVAILABLE');
  rejects(() => env.create(placed.id, 'ITEMS', 45_000, [{ orderItemId: tea.id, preparedQuantity: 0, unpreparedQuantity: 1 }]), 'REFUND_ITEMS_UNAVAILABLE');
  rejects(() => env.create(placed.id, 'ITEMS', 40_000, [{ orderItemId: tea.id, preparedQuantity: 1, unpreparedQuantity: 0 }]), 'INVALID_INPUT'); // amount ≠ items
  rejects(() => env.create(placed.id, 'ITEMS', 45_000, [{ orderItemId: 999, preparedQuantity: 1, unpreparedQuantity: 0 }]), 'ORDER_ITEM_NOT_FOUND');
  rejects(() => env.create(placed.id, 'ITEMS', 0, [{ orderItemId: tea.id, preparedQuantity: 0, unpreparedQuantity: 0 }]), 'INVALID_INPUT');
  rejects(() => env.create(placed.id, 'SURCHARGE', 45_000, [{ orderItemId: tea.id, preparedQuantity: 1, unpreparedQuantity: 0 }]), 'INVALID_INPUT'); // items only for ITEMS
  assert.equal(dump(env), before);
  const mixed = env.create(placed.id, 'ITEMS', 80_000, [{ orderItemId: coffee.id, preparedQuantity: 0, unpreparedQuantity: 1 }, { orderItemId: tea.id, preparedQuantity: 1, unpreparedQuantity: 0 }]);
  assert.deepEqual(mixed.items.map((item) => [item.name, item.preparedQuantity, item.unpreparedQuantity]), [['Cà phê sữa', 0, 1], ['Trà đào', 1, 0]]);
  rejects(() => env.create(placed.id, 'ITEMS', 45_000, [{ orderItemId: tea.id, preparedQuantity: 1, unpreparedQuantity: 0 }]), 'REFUND_ITEMS_UNAVAILABLE');
  // "Số tiền khác": a free amount without items, within what is left.
  assert.equal(env.source(placed.id, 'ITEMS').refundable, 0);
});

test('F6 the requester never decides their own request, even with both permissions', () => {
  const env = setup();
  const order = env.paidOrder();
  const own = env.create(order.id, 'SURCHARGE', 10_000);
  assert.deepEqual(own.allowedActions, []);
  const before = dump(env);
  rejects(() => env.refunds.approveRefund(own.id, { basis: 'Tự duyệt', requestId: env.id() }), 'SELF_APPROVAL_NOT_ALLOWED');
  rejects(() => env.refunds.rejectRefund(own.id, { basis: 'Tự duyệt', requestId: env.id() }), 'SELF_APPROVAL_NOT_ALLOWED');
  assert.equal(dump(env), before);
  env.as(approver);
  assert.deepEqual(env.refunds.getRefundRequest(own.id).allowedActions, ['APPROVE', 'REJECT']);
});

test('F7/F8 decisions need a basis; approval moves no money; rejection releases the hold; two approvers make one decision', () => {
  const env = setup();
  const order = env.paidOrder();
  const request = env.create(order.id, 'SURCHARGE', 10_000);
  env.as(approver);
  for (const basis of ['', ' ', 'x'.repeat(256)]) {
    rejects(() => env.refunds.approveRefund(request.id, { basis, requestId: env.id() }), 'INVALID_INPUT');
    rejects(() => env.refunds.rejectRefund(request.id, { basis, requestId: env.id() }), 'INVALID_INPUT');
  }
  const cashBefore = shiftCashOf(env.state, 1);
  const orderBefore = env.orders.getOrder(order.id);
  const approved = env.refunds.approveRefund(request.id, { basis: '  Đúng quy định  ', requestId: env.id() });
  assert.deepEqual([approved.status, approved.processing, approved.decision?.basis, approved.decision?.by], ['APPROVED', false, 'Đúng quy định', approver]);
  // AD05 shows the source's amounts as the server computes them (Behavior "Approving" 2).
  assert.deepEqual(approved.sourceAmounts, { collected: 60_000, refunded: 0, held: 10_000, refundable: 50_000 });
  assert.deepEqual(shiftCashOf(env.state, 1), cashBefore); // F8
  assert.deepEqual(env.orders.getOrder(order.id), orderBefore);
  env.as(second);
  rejects(() => env.refunds.approveRefund(request.id, { basis: 'Cũng duyệt', requestId: env.id() }), 'REFUND_STATE_CHANGED', { request: env.refunds.getRefundRequest(request.id) });
  rejects(() => env.refunds.rejectRefund(request.id, { basis: 'Từ chối muộn', requestId: env.id() }), 'REFUND_STATE_CHANGED'); // D34: reject is not withdraw
  env.as(requester);
  const other = env.create(order.id, 'SURCHARGE', 50_000);
  assert.equal(env.source(order.id, 'SURCHARGE').refundable, 0);
  env.as(approver);
  const rejected = env.refunds.rejectRefund(other.id, { basis: 'Không đủ căn cứ', requestId: env.id() });
  assert.deepEqual([rejected.status, rejected.processing, rejected.allowedActions], ['REJECTED', false, []]);
  assert.equal(env.source(order.id, 'SURCHARGE').refundable, 50_000);
  rejects(() => env.refunds.getRefundRequest(999), 'REFUND_REQUEST_NOT_FOUND');
});

test('F18/D34 withdraw needs an approved or refused request without a pending refund, and a basis; it releases the hold', () => {
  const env = setup();
  const order = env.paidOrder();
  const pending = env.create(order.id, 'SURCHARGE', 10_000);
  env.as(approver);
  rejects(() => env.refunds.withdrawRefund(pending.id, { basis: 'Rút', requestId: env.id() }), 'REFUND_STATE_CHANGED');
  env.refunds.approveRefund(pending.id, { basis: 'Duyệt', requestId: env.id() });
  rejects(() => env.refunds.withdrawRefund(pending.id, { basis: '', requestId: env.id() }), 'INVALID_INPUT');
  assert.deepEqual(env.refunds.getRefundRequest(pending.id).allowedActions, ['WITHDRAW', 'EXECUTE']);
  const withdrawn = env.refunds.withdrawRefund(pending.id, { basis: 'Khách không nhận', requestId: env.id() });
  assert.deepEqual([withdrawn.status, withdrawn.decision?.basis], ['REJECTED', 'Khách không nhận']);
  assert.equal(env.source(order.id, 'SURCHARGE').refundable, 60_000);
  // A transfer in progress cannot be withdrawn; a refused one can.
  env.as(requester);
  const transfer = env.create(order.id, 'SURCHARGE', 20_000);
  env.approve(transfer.id);
  env.execute(transfer.id, 'BANK_TRANSFER');
  env.as(approver);
  rejects(() => env.refunds.withdrawRefund(transfer.id, { basis: 'Rút', requestId: env.id() }), 'REFUND_IN_PROGRESS');
  env.refunds.recordRefundResult(transfer.id, { outcome: 'REFUSED', requestId: env.id() });
  assert.equal(env.refunds.withdrawRefund(transfer.id, { basis: 'Ngân hàng từ chối nhiều lần', requestId: env.id() }).status, 'REJECTED');
  assert.equal(env.source(order.id, 'SURCHARGE').refundable, 60_000);
});

test('F9/F10 cash execution needs approval and an open shift; the refund leaves the open shift\'s drawer', () => {
  const env = setup();
  const order = env.paidOrder(); // collected on shift 1
  const request = env.create(order.id, 'SURCHARGE', 30_000);
  rejects(() => env.execute(request.id, 'CASH'), 'REFUND_STATE_CHANGED');
  env.approve(request.id);
  env.openShift(2);
  env.pos.shift.close({ countedCash: 0, explanation: null });
  const before = dump(env);
  rejects(() => env.execute(request.id, 'CASH'), 'SHIFT_NOT_OPEN');
  rejects(() => env.refunds.executeRefund(request.id, { method: 'CHEQUE' as 'CASH', requestId: env.id() }), 'INVALID_INPUT');
  assert.equal(dump(env), before);
  env.openShift(3);
  env.state.addPayment({ orderId: null, method: 'CASH', status: 'CONFIRMED', amount: 50_000, cashReceived: 50_000, change: 0, transferContent: null, bankReference: null, reconciliationReason: null, reportedAmount: null }); // cash in shift 3's drawer
  const done = env.execute(request.id, 'CASH');
  assert.deepEqual([done.status, done.processing, done.refund?.status, done.refund?.method, done.refund?.shift.id, done.refund?.code], ['COMPLETED', false, 'SUCCEEDED', 'CASH', 3, 'GD003']);
  assert.equal(done.payment.shift.id, 1); // the collection keeps its shift
  const cash = shiftCashOf(env.state, 3);
  assert.deepEqual([cash.cashRefunded, cash.expected], [30_000, 20_000]);
  assert.equal(shiftCashOf(env.state, 1).cashRefunded, 0);
  assert.equal(env.orders.getOrder(order.id).amounts.refunded, 30_000);
});

test('F11–F13 a transfer stays "Chờ xử lý" with its hold; unknown changes nothing; refused keeps the hold and can be retried', () => {
  const env = setup();
  const order = env.paidOrder();
  const request = env.create(order.id, 'ITEMS', 50_000);
  env.approve(request.id);
  const started = env.execute(request.id, 'BANK_TRANSFER');
  assert.deepEqual([started.status, started.processing, started.refund?.status, started.allowedActions], ['APPROVED', true, 'PENDING', ['RECORD_RESULT']]);
  assert.equal(env.source(order.id, 'ITEMS').held, 50_000);
  assert.equal(shiftCashOf(env.state, 1).transferRefunded, 0);
  const before = dump(env);
  assert.deepEqual(env.refunds.recordRefundResult(request.id, { outcome: 'UNKNOWN', requestId: env.id() }), env.refunds.getRefundRequest(request.id));
  assert.equal(dump(env), before);
  const refused = env.refunds.recordRefundResult(request.id, { outcome: 'REFUSED', requestId: env.id() });
  assert.deepEqual([refused.status, refused.processing, refused.refund, refused.allowedActions], ['FAILED', true, null, ['EXECUTE']]);
  for (const scope of ['sales', 'approve'] as const) {
    const { items } = env.refunds.getRefundRequests({ scope, status: 'FAILED', search: '', page: 1, pageSize: 10 });
    assert.deepEqual(items.map(({ id, status }) => ({ id, status })), [{ id: request.id, status: 'FAILED' }]);
  }
  assert.equal(env.source(order.id, 'ITEMS').held, 50_000);
  assert.equal(env.orders.getOrder(order.id).amounts.refunded, 0);
  env.execute(request.id, 'BANK_TRANSFER');
  for (const bankReference of ['', '   ', 'x'.repeat(51)]) {
    rejects(() => env.refunds.recordRefundResult(request.id, { outcome: 'SUCCEEDED', bankReference, requestId: env.id() }), 'INVALID_INPUT');
  }
  const other = env.paidOrder(2);
  env.bank.receiveTransfer({ bankTxnId: 'FT-USED', content: 'không khớp', amount: 1 });
  rejects(() => env.refunds.recordRefundResult(request.id, { outcome: 'SUCCEEDED', bankReference: 'FT-USED', requestId: env.id() }), 'BANK_REFERENCE_USED');
  const done = env.refunds.recordRefundResult(request.id, { outcome: 'SUCCEEDED', bankReference: ' FT-REFUND-1 ', requestId: env.id() });
  assert.deepEqual([done.status, done.refund?.status, done.refund?.bankReference], ['COMPLETED', 'SUCCEEDED', 'FT-REFUND-1']);
  assert.equal(shiftCashOf(env.state, 1).transferRefunded, 50_000);
  assert.equal(shiftCashOf(env.state, 1).cashRefunded, 0);
  // A repeated result with the same content is ignored; another one is refused.
  assert.deepEqual(env.refunds.recordRefundResult(request.id, { outcome: 'SUCCEEDED', bankReference: 'FT-REFUND-1', requestId: env.id() }), done);
  rejects(() => env.refunds.recordRefundResult(request.id, { outcome: 'REFUSED', requestId: env.id() }), 'REFUND_ALREADY_COMPLETED');
  const second = env.create(other.id, 'SURCHARGE', 1_000);
  env.approve(second.id);
  env.execute(second.id, 'BANK_TRANSFER');
  rejects(() => env.refunds.recordRefundResult(second.id, { outcome: 'SUCCEEDED', bankReference: 'FT-REFUND-1', requestId: env.id() }), 'BANK_REFERENCE_USED');
});

test('F14 a transfer result is recorded after the shift closed; the refund keeps the shift it started in', () => {
  const env = setup();
  const order = env.paidOrder();
  const request = env.create(order.id, 'SURCHARGE', 10_000);
  env.approve(request.id);
  env.execute(request.id, 'BANK_TRANSFER');
  env.pos.shift.close({ countedCash: 0, explanation: null });
  const done = env.refunds.recordRefundResult(request.id, { outcome: 'SUCCEEDED', bankReference: 'FT-LATE', requestId: env.id() });
  assert.deepEqual([done.status, done.refund?.shift.id], ['COMPLETED', 1]);
});

test('F15 a request is refunded at most once, whatever the requestId', () => {
  const env = setup();
  const order = env.paidOrder();
  const transfer = env.create(order.id, 'ITEMS', 10_000);
  env.approve(transfer.id);
  env.execute(transfer.id, 'BANK_TRANSFER');
  rejects(() => env.execute(transfer.id, 'CASH'), 'REFUND_IN_PROGRESS');
  const cash = env.create(order.id, 'SURCHARGE', 10_000);
  env.approve(cash.id);
  env.execute(cash.id, 'CASH');
  rejects(() => env.execute(cash.id, 'CASH'), 'REFUND_ALREADY_COMPLETED');
  rejects(() => env.execute(cash.id, 'BANK_TRANSFER'), 'REFUND_ALREADY_COMPLETED');
  assert.equal(env.refundState.transactions.filter((item) => item.requestId === cash.id).length, 1);
});

test('F16/F17 a refund changes neither the order, its collection and receipt, nor the table or rental', () => {
  const env = setup({ seed: { rentals: [rentalSeed()] } });
  const order = env.paidOrder();
  const paymentId = env.state.paymentsOf(order.id)[0].id;
  const receipt = env.receipts.issueReceipt(paymentId, { channel: 'VIEW', requestId: env.id() }).receipt;
  const roomOrder = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Cà phê đen')], requestId: env.id() }).order;
  env.payments.payCash(roomOrder.id, { expectedAmount: roomOrder.amounts.due, cashReceived: roomOrder.amounts.due, requestId: env.id() });
  const collections = JSON.stringify(env.state.payments);
  const tables = JSON.stringify(env.pos.tables);
  for (const [orderId, kind] of [[order.id, 'SURCHARGE'], [roomOrder.id, 'ITEMS']] as const) {
    const request = env.create(orderId, kind, 5_000);
    env.approve(request.id);
    env.execute(request.id, 'CASH');
  }
  const after = env.orders.getOrder(order.id);
  assert.ok(orderSchema.safeParse(after).success);
  assert.deepEqual([after.status, after.amounts.total, after.amounts.paid, after.amounts.due, after.amounts.refunded], ['PAID', 175_000, 175_000, 0, 5_000]);
  assert.equal(JSON.stringify(env.state.payments), collections);
  assert.equal(JSON.stringify(env.pos.tables), tables);
  assert.deepEqual(env.receipts.issueReceipt(paymentId, { channel: 'PRINT', requestId: env.id() }).receipt, receipt);
  rejects(() => env.payments.payCash(order.id, { expectedAmount: 5_000, cashReceived: 5_000, requestId: env.id() }), 'ORDER_ALREADY_PAID');
  assert.equal(env.rentals.getRental(1).status, 'IN_USE');
  const summary = env.payments.getPaymentSummary(order.id);
  assert.ok(paymentSummarySchema.safeParse(summary).success);
  assert.deepEqual(summary.refunds.map((item) => [item.status, item.amount, item.method]), [['COMPLETED', 5_000, 'CASH']]);
  assert.equal(summary.amounts.refunded, 5_000);
  assert.ok(after.allowedActions.includes('REQUEST_REFUND'));
});

test('F20 a collection in reconciliation is refunded only in full; completing it resolves the collection and unlocks the order', () => {
  const env = setup();
  const order = env.tableOrder(1);
  const qr = env.payments.requestQr(order.id, { expectedAmount: 115_000, requestId: env.id() });
  env.bank.receiveTransfer({ bankTxnId: 'FT-WRONG', content: qr.payment.transferContent!, amount: 100_000 }); // AMOUNT_MISMATCH
  env.bank.receiveTransfer({ bankTxnId: 'FT-ORPHAN', content: 'CAFEINN ???', amount: 40_000 }); // REFERENCE_MISMATCH, no order
  const page = env.refunds.getUnresolvedCollections({ page: 1, pageSize: 20 });
  assert.ok(unresolvedCollectionPageSchema.safeParse(page).success);
  assert.deepEqual(page.items.map((item) => [item.reason, item.order?.id ?? null, item.refundable]), [['AMOUNT_MISMATCH', order.id, true], ['REFERENCE_MISMATCH', null, true]]);
  const mismatch = page.items[0].payment;
  const before = dump(env);
  rejects(() => env.refunds.createRefundRequest({ target: { kind: 'COLLECTION', paymentId: mismatch.id }, amount: 50_000, items: [], reason: 'Sai số tiền', requestId: env.id() }), 'INVALID_INPUT');
  assert.equal(dump(env), before);
  const request = env.refunds.createRefundRequest({ target: { kind: 'COLLECTION', paymentId: mismatch.id }, amount: 100_000, items: [], reason: 'Sai số tiền', requestId: env.id() });
  assert.deepEqual([request.source.kind, request.order?.id, request.amount], ['COLLECTION', order.id, 100_000]);
  assert.deepEqual(env.payments.getPayment(mismatch.id).payment.refundRequest, { id: request.id, code: request.code, status: 'PENDING_APPROVAL', processing: false });
  assert.equal(env.refunds.getUnresolvedCollections({ page: 1, pageSize: 20 }).items[0].refundable, false);
  rejects(() => env.refunds.createRefundRequest({ target: { kind: 'COLLECTION', paymentId: mismatch.id }, amount: 100_000, items: [], reason: 'Lần hai', requestId: env.id() }), 'REFUND_AMOUNT_EXCEEDED', { refundable: 0 });
  env.approve(request.id);
  assert.equal(env.payments.getPayment(mismatch.id).payment.refundRequest?.processing, false);
  env.execute(request.id, 'BANK_TRANSFER');
  const pending = env.refunds.getUnresolvedCollections({ page: 1, pageSize: 20 }).items[0].payment.refundRequest;
  assert.deepEqual(pending, { id: request.id, code: request.code, status: 'APPROVED', processing: true });
  assert.equal(env.state.refunds.open().find((item) => item.id === request.id)?.status, 'PROCESSING');
  env.refunds.recordRefundResult(request.id, { outcome: 'UNKNOWN', requestId: env.id() });
  assert.deepEqual(env.payments.getPayment(mismatch.id).payment.refundRequest, pending);
  env.refunds.recordRefundResult(request.id, { outcome: 'SUCCEEDED', bankReference: 'FT-BACK-1', requestId: env.id() });
  const summary = env.payments.getPaymentSummary(order.id);
  assert.deepEqual([summary.paymentState, summary.unresolvedPayments.length, summary.allowedActions], ['UNPAID', 0, ['PAY_CASH', 'PAY_QR']]);
  assert.ok(env.payments.getPayment(mismatch.id).payment.resolvedAt);
  assert.equal(env.payments.getPayment(mismatch.id).payment.refundRequest?.processing, false);
  assert.equal(env.orders.getOrder(order.id).amounts.paid, 0); // no effect on revenue
  assert.deepEqual(env.refunds.getUnresolvedCollections({ page: 1, pageSize: 20 }).items.map((item) => item.reason), ['REFERENCE_MISMATCH']);
  assert.ok(env.pos.shift.current);
  // A collection without an order goes the same way.
  const orphan = env.refunds.createRefundRequest({ target: { kind: 'COLLECTION', paymentId: page.items[1].payment.id }, amount: 40_000, items: [], reason: 'Không rõ nguồn', requestId: env.id() });
  assert.equal(orphan.order, null);
});

test('F20 recheckable reasons and confirmed collections cannot be refunded through a COLLECTION target', () => {
  const env = setup({ failFlag: true });
  const order = env.tableOrder(1);
  const cash = env.payments.payCash(order.id, { expectedAmount: 115_000, cashReceived: 115_000, requestId: env.id() }); // 4a: ORDER_UPDATE_FAILED
  const page = env.refunds.getUnresolvedCollections({ page: 1, pageSize: 20 });
  assert.deepEqual(page.items.map((item) => [item.reason, item.refundable]), [['ORDER_UPDATE_FAILED', false]]);
  rejects(() => env.refunds.createRefundRequest({ target: { kind: 'COLLECTION', paymentId: cash.payment.id }, amount: 115_000, items: [], reason: 'x', requestId: env.id() }), 'REFUND_NOT_ALLOWED');
  const paid = env.paidOrder(2);
  const confirmed = env.state.paymentsOf(paid.id)[0];
  rejects(() => env.refunds.createRefundRequest({ target: { kind: 'COLLECTION', paymentId: confirmed.id }, amount: confirmed.amount, items: [], reason: 'x', requestId: env.id() }), 'REFUND_NOT_ALLOWED');
  rejects(() => env.refunds.createRefundRequest({ target: { kind: 'COLLECTION', paymentId: 999 }, amount: 1, items: [], reason: 'x', requestId: env.id() }), 'PAYMENT_NOT_FOUND');
});

test('F21 a cash refund above the drawer is refused with the available amount; the exact amount works; a transfer is not limited', () => {
  const env = setup();
  const order = env.paidOrder(); // 175 000 cash in shift 1
  env.openShift(2); // empty drawer
  env.state.addPayment({ orderId: null, method: 'CASH', status: 'CONFIRMED', amount: 40_000, cashReceived: 40_000, change: 0, transferContent: null, bankReference: null, reconciliationReason: null, reportedAmount: null });
  const request = env.create(order.id, 'ITEMS', 40_001);
  env.approve(request.id);
  const before = dump(env);
  rejects(() => env.execute(request.id, 'CASH'), 'INSUFFICIENT_DRAWER_CASH', { available: 40_000 });
  assert.equal(dump(env), before);
  assert.equal(env.execute(request.id, 'BANK_TRANSFER').refund?.status, 'PENDING');
  const exact = env.create(order.id, 'SURCHARGE', 40_000);
  env.approve(exact.id);
  assert.equal(env.execute(exact.id, 'CASH').status, 'COMPLETED');
  assert.equal(shiftCashOf(env.state, 2).expected, 0);
});

test('the lists page, filter and search; the sales list puts requests needing action first', () => {
  const env = setup();
  const order = env.paidOrder();
  const a = env.create(order.id, 'SURCHARGE', 1_000); // pending approval
  const b = env.create(order.id, 'SURCHARGE', 2_000);
  env.approve(b.id); // approved: EXECUTE
  const c = env.create(order.id, 'SURCHARGE', 3_000);
  env.approve(c.id);
  env.execute(c.id, 'CASH'); // completed
  const d = env.create(order.id, 'ITEMS', 4_000);
  env.approve(d.id);
  env.execute(d.id, 'BANK_TRANSFER'); // processing
  const list = (criteria: Partial<Parameters<typeof env.refunds.getRefundRequests>[0]>) => env.refunds.getRefundRequests({ scope: 'approve', status: 'ALL', search: '', page: 1, pageSize: 20, ...criteria });
  const all = list({});
  assert.ok(refundRequestPageSchema.safeParse(all).success);
  assert.deepEqual(all.items.map((item) => item.id), [d.id, c.id, b.id, a.id]); // newest first
  assert.deepEqual(list({ status: 'PENDING_APPROVAL' }).items.map((item) => item.id), [a.id]);
  assert.deepEqual(list({ status: 'APPROVED' }).items.map((item) => item.id), [b.id]);
  assert.deepEqual(list({ status: 'PROCESSING' }).items.map((item) => item.id), [d.id]);
  assert.deepEqual(list({ status: 'COMPLETED' }).items.map((item) => item.id), [c.id]);
  assert.deepEqual(list({ search: 'yc002' }).items.map((item) => item.id), [b.id]);
  assert.equal(list({ search: order.code.toLowerCase() }).items.length, 4);
  const paged = list({ pageSize: 3, page: 2 });
  assert.deepEqual([paged.items.map((item) => item.id), paged.pagination], [[a.id], { page: 2, pageSize: 3, totalItems: 4, totalPages: 2 }]);
  assert.deepEqual(list({ page: 5 }).items, []);
  const sales = env.refunds.getRefundRequests({ scope: 'sales', status: 'ALL', search: '', page: 1, pageSize: 20 });
  assert.deepEqual(sales.items.map((item) => item.id), [d.id, b.id, c.id, a.id]);
});

test('W1 a repeated requestId returns the stored result; the same id for another target is refused', () => {
  const env = setup();
  const order = env.paidOrder();
  const allocationId = env.source(order.id, 'SURCHARGE').allocationId;
  const body = { target: { kind: 'ALLOCATION' as const, allocationId }, amount: 1_000, items: [], reason: 'x', requestId: 'same-create' };
  const first = env.refunds.createRefundRequest(body);
  assert.deepEqual(env.refunds.createRefundRequest(body), first);
  assert.equal(env.refundState.requests.length, 1);
  rejects(() => env.refunds.createRefundRequest({ ...body, target: { kind: 'ALLOCATION', allocationId: env.source(order.id, 'ITEMS').allocationId } }), 'INVALID_INPUT');
  env.as(approver);
  const approved = env.refunds.approveRefund(first.id, { basis: 'ok', requestId: 'same-approve' });
  assert.deepEqual(env.refunds.approveRefund(first.id, { basis: 'ok', requestId: 'same-approve' }), approved);
  env.as(requester);
  const executed = env.refunds.executeRefund(first.id, { method: 'CASH', requestId: 'same-execute' });
  assert.deepEqual(env.refunds.executeRefund(first.id, { method: 'CASH', requestId: 'same-execute' }), executed);
  assert.equal(env.refundState.transactions.length, 1);
  rejects(() => env.refunds.executeRefund(first.id, { method: 'CASH', requestId: '' }), 'INVALID_INPUT');
  const other = env.create(order.id, 'SURCHARGE', 1_000);
  rejects(() => env.refunds.executeRefund(other.id, { method: 'CASH', requestId: 'same-execute' }), 'INVALID_INPUT');
});

test('S5/S7 the drawer and the backlog follow the requests', () => {
  const env = setup();
  const order = env.paidOrder();
  const held = env.create(order.id, 'SURCHARGE', 5_000);
  const backlog = env.shifts.getClosingPreview().backlog.filter((entry) => entry.kind === 'REFUND');
  assert.deepEqual(backlog.map((entry) => [entry.key, entry.code, entry.due, entry.state, entry.order?.id]), [[`REFUND:${held.id}`, 'YC001', 5_000, 'PENDING_APPROVAL', order.id]]);
  env.approve(held.id);
  env.execute(held.id, 'CASH');
  const preview = env.shifts.getClosingPreview();
  assert.deepEqual(preview.backlog.filter((entry) => entry.kind === 'REFUND'), []);
  assert.deepEqual([preview.cash.cashCollected, preview.cash.cashRefunded, preview.cash.expected], [175_000, 5_000, 170_000]);
});

test('the composed backend seeds one request in each state, on the seeded paid orders, with a cash refund in shift 2', async () => {
  const { resetFixtureBackend, simulateRequest } = await import('../src/features/room-bookings/api/fixture-backend.ts');
  const { at } = await import('./support/payment-fixture.ts');
  resetFixtureBackend(() => new Date(at('10:10')), () => ({ id: 1, name: 'Lê Thu Trang' }));
  const page = await simulateRequest((backend) => backend.getRefundRequests({ scope: 'approve', status: 'ALL', search: '', page: 1, pageSize: 20 }));
  assert.ok(refundRequestPageSchema.safeParse(page).success);
  const states = page.items.map((item) => (item.processing ? 'PROCESSING' : item.status)).sort();
  assert.deepEqual(states, ['APPROVED', 'COMPLETED', 'PENDING_APPROVAL', 'PROCESSING', 'REJECTED']);
  assert.deepEqual(new Set(page.items.map((item) => item.requestedBy.id)), new Set([2, 3]));
  const pending = page.items.find((item) => item.status === 'PENDING_APPROVAL')!;
  assert.deepEqual(pending.allowedActions, ['APPROVE', 'REJECT']); // the signed-in person did not request it
  const completed = page.items.find((item) => item.status === 'COMPLETED')!;
  assert.deepEqual([completed.refund?.method, completed.refund?.shift.id], ['CASH', 2]);
  const preview = await simulateRequest((backend) => backend.getClosingPreview());
  assert.equal(preview.cash.cashRefunded, 20_000);
  for (const orderId of new Set(page.items.map((item) => item.order!.id))) {
    const sources = await simulateRequest((backend) => backend.getRefundSources(orderId));
    assert.ok(refundSourcesSchema.safeParse(sources).success); // amounts add up to what was collected
    assert.ok(sources.sources.some((source) => source.refundable > 0));
  }
});
