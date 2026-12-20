import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'America/Los_Angeles';

const { setupPayments, rentalSeed, rejects } = await import('./support/payment-fixture.ts');
const { createRefundFixtureState, createRefundStore } = await import('../src/features/refunds/fixture.ts');
const { orderItemSchema } = await import('../src/features/orders/schemas/order.schema.ts');
const { preparationOrderSchema, preparationQueueSchema } = await import('../src/features/orders/schemas/preparation.schema.ts');
const { lineStatusView } = await import('../src/features/orders/pos-view.ts');

// F19 (docs/refunds-and-shifts.md): unprepared units chosen for a refund leave the work to prepare
// while the request holds them, return after a rejection or withdrawal, and stay out once refunded.

const requester = { id: 11, name: 'Phạm Gia Minh' };
const approver = { id: 12, name: 'Đỗ Minh Khôi' };

function setup(options: Parameters<typeof setupPayments>[1] = {}) {
  const who = { value: requester };
  const env = setupPayments('10:00', { ...options, account: () => who.value });
  const refunds = createRefundStore(createRefundFixtureState(env.state));
  const as = (account: { id: number; name: string }) => { who.value = account; };
  const pay = (orderId: number) => {
    const due = env.orders.getOrder(orderId).amounts.due;
    env.payments.payCash(orderId, { expectedAmount: due, cashReceived: due, requestId: env.id() });
  };
  const itemsSource = (orderId: number) => refunds.getRefundSources(orderId).sources.find((source) => source.kind === 'ITEMS')!;
  const request = (orderId: number, items: { orderItemId: number; preparedQuantity: number; unpreparedQuantity: number }[], amount: number) => (
    refunds.createRefundRequest({ target: { kind: 'ALLOCATION', allocationId: itemsSource(orderId).allocationId }, amount, items, reason: 'Hết nguyên liệu', requestId: env.id() })
  );
  const decide = (kind: 'approveRefund' | 'rejectRefund' | 'withdrawRefund', id: number) => {
    as(approver);
    const result = refunds[kind](id, { basis: 'Đã kiểm tra', requestId: env.id() });
    as(requester);
    return result;
  };
  const queue = (tab: 'pending' | 'prepared' = 'pending') => env.preparation.getPreparationQueue({ tab, search: '', serviceType: null });
  const item = (orderId: number, itemId: number) => env.orders.getOrder(orderId).items.find((line) => line.id === itemId)!;
  return { ...env, refunds, as, pay, request, decide, queue, item };
}

test('F19 held units cannot be prepared, show as held, and return after a rejection', () => {
  const env = setup();
  const order = env.tableOrder(1); // coffee ×2, tea ×1
  env.pay(order.id);
  const [coffee, tea] = order.items;
  const held = env.request(order.id, [{ orderItemId: coffee.id, preparedQuantity: 0, unpreparedQuantity: 1 }], 35_000);
  const line = env.item(order.id, coffee.id);
  assert.ok(orderItemSchema.safeParse(line).success);
  assert.deepEqual([line.remainingQuantity, line.refundHeldQuantity, line.refundedQuantity, line.cancelledQuantity, line.status], [1, 1, 0, 0, 'PENDING']);
  const summary = env.queue().items.find((entry) => entry.orderId === order.id)!;
  assert.deepEqual([summary.pendingUnits, summary.refundHeldUnits], [2, 1]);
  rejects(() => env.preparation.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: coffee.id, quantity: 2 }] }), 'PREPARE_QUANTITY_INVALID', { remainingQuantity: 1 });
  env.preparation.prepareItems(order.id, { operationId: env.id(), all: true, throughOrderItemId: order.items.at(-1)!.id }); // "Làm xong tất cả"
  const detail = env.preparation.getPreparationOrder(order.id);
  assert.ok(preparationOrderSchema.safeParse(detail).success);
  assert.deepEqual([detail.pendingUnits, detail.refundHeldUnits, detail.preparedUnits], [0, 1, 2]);
  assert.deepEqual(detail.items.map((entry) => [entry.id, entry.remainingQuantity, entry.refundHeldQuantity, entry.status]), [[coffee.id, 0, 1, 'PREPARED'], [tea.id, 0, 0, 'PREPARED']]);
  env.decide('rejectRefund', held.id);
  assert.deepEqual([env.item(order.id, coffee.id).remainingQuantity, env.item(order.id, coffee.id).refundHeldQuantity], [1, 0]);
  assert.equal(env.queue().items.find((entry) => entry.orderId === order.id)!.pendingUnits, 1);
});

test('F19 withdrawn units return; completed ones stay out as refunded; the cancelled count never changes', () => {
  const env = setup();
  const order = env.tableOrder(1);
  env.pay(order.id);
  const [coffee, tea] = order.items;
  const withdrawn = env.request(order.id, [{ orderItemId: tea.id, preparedQuantity: 0, unpreparedQuantity: 1 }], 45_000);
  env.decide('approveRefund', withdrawn.id);
  assert.equal(env.item(order.id, tea.id).status, 'REFUND_HELD');
  env.decide('withdrawRefund', withdrawn.id);
  assert.deepEqual([env.item(order.id, tea.id).remainingQuantity, env.item(order.id, tea.id).status], [1, 'PENDING']);
  const refunded = env.request(order.id, [{ orderItemId: coffee.id, preparedQuantity: 0, unpreparedQuantity: 2 }], 70_000);
  env.decide('approveRefund', refunded.id);
  env.refunds.executeRefund(refunded.id, { method: 'CASH', requestId: env.id() });
  const line = env.item(order.id, coffee.id);
  assert.deepEqual([line.remainingQuantity, line.refundHeldQuantity, line.refundedQuantity, line.cancelledQuantity, line.amount, line.status], [0, 0, 2, 0, 70_000, 'REFUNDED']);
  assert.deepEqual(lineStatusView(line), { key: 'orders.lineStatus.REFUNDED', values: {} });
  // "1/2 đã làm" counts only the units to make, not held or refunded ones.
  assert.deepEqual(lineStatusView({ status: 'PENDING', preparedQuantity: 1, remainingQuantity: 1 }).values, { prepared: 1, total: 2 });
  assert.equal(env.orders.getOrder(order.id).amounts.total, 115_000); // CL-20: the paid order keeps its amounts
});

test('F19 a mixed choice holds only its unprepared units; prepared ones stay prepared', () => {
  const env = setup();
  const order = env.tableOrder(1);
  const [coffee] = order.items;
  env.preparation.prepareItems(order.id, { operationId: env.id(), lines: [{ orderItemId: coffee.id, quantity: 1 }] });
  env.pay(order.id);
  env.request(order.id, [{ orderItemId: coffee.id, preparedQuantity: 1, unpreparedQuantity: 1 }], 70_000);
  const line = env.item(order.id, coffee.id);
  assert.deepEqual([line.preparedQuantity, line.remainingQuantity, line.refundHeldQuantity, line.status], [1, 0, 1, 'PREPARED']);
});

test('F19 an order whose only open units are held stays in "Chờ làm", after the orders with work, and not in "Đã làm"', () => {
  const env = setup();
  const first = env.tableOrder(1);
  env.set('10:05');
  const second = env.tableOrder(2);
  env.pay(first.id);
  env.request(first.id, first.items.map((line) => ({ orderItemId: line.id, preparedQuantity: 0, unpreparedQuantity: line.quantity })), 115_000);
  const pending = env.queue();
  assert.ok(preparationQueueSchema.safeParse(pending).success);
  assert.deepEqual(pending.items.map((entry) => [entry.orderId, entry.pendingUnits, entry.refundHeldUnits, entry.oldestPendingAt === null]), [[second.id, 3, 0, false], [first.id, 0, 3, true]]);
  assert.equal(pending.counts.pending, 2);
  assert.deepEqual(env.queue('prepared').items, []);
});

test('F19 held units block neither table release nor room readiness', () => {
  const env = setup({ seed: { rentals: [rentalSeed()] } });
  const order = env.tableOrder(1);
  env.pay(order.id);
  const blockers = () => env.orders.getTableOrders(1).blockers;
  assert.deepEqual(blockers().map((entry) => entry.pendingUnits), [3]);
  const visitId = env.pos.tables.find((table) => table.id === 1)!.visitId!;
  env.request(order.id, order.items.map((line) => ({ orderItemId: line.id, preparedQuantity: 0, unpreparedQuantity: line.quantity })), 115_000);
  assert.deepEqual(blockers(), []);
  assert.equal(env.orders.releaseTable(1, visitId).status, 'RELEASED');

  const roomOrder = env.orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 1 }, lines: [env.line('Cà phê đen')], requestId: env.id() }).order;
  env.pay(roomOrder.id);
  env.rentals.checkOut(1);
  assert.ok(env.rentals.getRental(1).readyBlockers.includes('ITEMS_PENDING'));
  env.request(roomOrder.id, [{ orderItemId: roomOrder.items[0].id, preparedQuantity: 0, unpreparedQuantity: 1 }], roomOrder.items[0].unitPrice);
  assert.equal(env.rentals.getRental(1).readyBlockers.includes('ITEMS_PENDING'), false);
});

test('a live preparation answer without the new counts still parses with 0', () => {
  const line = {
    id: 1, menuItem: { id: 1, name: 'Cà phê sữa' }, quantity: 2, preparedQuantity: 1, cancelledQuantity: 0, remainingQuantity: 1, minQuantity: 1,
    unitPrice: 35_000, amount: 70_000, notes: null, createdAt: '2026-12-10T03:00:00.000Z', status: 'PENDING',
  };
  const parsed = orderItemSchema.parse(line);
  assert.deepEqual([parsed.refundHeldQuantity, parsed.refundedQuantity], [0, 0]);
  const summary = {
    orderId: 1, code: 'DH001', serviceType: 'DINE_IN', location: 'B01', status: 'OPEN', pendingUnits: 1, preparedUnits: 1,
    oldestPendingAt: '2026-12-10T03:00:00.000Z', deadlineAt: '2026-12-10T03:15:00.000Z',
  };
  const queue = preparationQueueSchema.parse({ items: [summary], counts: { pending: 1, prepared: 0 }, serverTime: '2026-12-10T03:05:00.000Z' });
  assert.equal(queue.items[0].refundHeldUnits, 0);
  assert.equal(orderItemSchema.safeParse({ ...line, refundHeldQuantity: 1 }).success, false); // counts must still add up
});
