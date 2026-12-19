import assert from 'node:assert/strict';
import test from 'node:test';

const { orderItemSchema, orderSchema, placeOrderResultSchema, posMenuSchema } = await import('../src/features/orders/schemas/order.schema.ts');
const { preparationOrderSchema, prepareResultSchema } = await import('../src/features/orders/schemas/preparation.schema.ts');

const item = {
  id: 1, menuItem: { id: 1, name: 'Cà phê sữa' }, quantity: 3, preparedQuantity: 1, cancelledQuantity: 1, remainingQuantity: 1, minQuantity: 2,
  unitPrice: 35_000, amount: 70_000, notes: 'Ít đá', createdAt: '2026-12-05T13:42:00.000Z', status: 'PENDING',
};

const order = {
  id: 3, code: 'DH003', serviceType: 'DINE_IN', table: { id: 1, code: 'B01', areaName: 'Khu acoustic' }, rental: null, status: 'OPEN', paymentState: 'UNPAID',
  createdAt: '2026-12-05T13:42:00.000Z', shiftId: 1, items: [item],
  surcharges: [{ id: 1, label: 'Acoustic', unitPrice: 30_000, quantity: 2, amount: 60_000 }],
  amounts: { items: 70_000, surcharges: 60_000, roomCharge: 0, total: 130_000, paid: 0, due: 130_000, refunded: 0 },
  preparation: { pendingUnits: 1, preparedUnits: 1, cancelledUnits: 1 },
  allowedActions: ['ADD_ITEMS', 'CANCEL_ITEMS'],
  cancelBlockers: ['ITEMS_PREPARED', 'OTHER_CHARGES'],
};

test('order DTOs parse', () => {
  assert.ok(orderSchema.safeParse(order).success);
  assert.ok(placeOrderResultSchema.safeParse({ order, created: true }).success);
  assert.ok(posMenuSchema.safeParse({ categories: [{ id: 1, name: 'Cà phê' }], items: [{ id: 1, categoryId: 1, name: 'Cà phê sữa', unitPrice: 35_000, status: 'OUT_OF_STOCK' }] }).success);
  const preparation = {
    orderId: 3, code: 'DH003', serviceType: 'DINE_IN', location: 'B01', status: 'PAID', pendingUnits: 1, preparedUnits: 1,
    oldestPendingAt: '2026-12-05T13:42:00.000Z', deadlineAt: '2026-12-05T13:57:00.000Z', createdAt: '2026-12-05T13:42:00.000Z', items: [item], waitThresholdMinutes: 15,
  };
  assert.ok(prepareResultSchema.safeParse({ order: preparation, alreadyProcessed: false }).success);
  assert.equal(preparationOrderSchema.safeParse({ ...preparation, waitThresholdMinutes: 0 }).success, false);
});

test('a line whose counts break the ERD CHECK or are negative fails', () => {
  assert.equal(orderItemSchema.safeParse({ ...item, preparedQuantity: 2, cancelledQuantity: 2 }).success, false); // prepared + cancelled > quantity
  assert.equal(orderItemSchema.safeParse({ ...item, remainingQuantity: 2 }).success, false); // remaining must be derived
  assert.equal(orderItemSchema.safeParse({ ...item, minQuantity: 1 }).success, false);
  assert.equal(orderItemSchema.safeParse({ ...item, preparedQuantity: -1, remainingQuantity: 3, minQuantity: 0 }).success, false);
  assert.equal(orderItemSchema.safeParse({ ...item, status: 'DELIVERED' }).success, false); // no delivery state (D10)
});

test('contract drift fails at the boundary', () => {
  assert.equal(orderSchema.safeParse({ ...order, serviceType: 'DELIVERY' }).success, false);
  assert.equal(orderSchema.safeParse({ ...order, amounts: { ...order.amounts, due: -1 } }).success, false);
  assert.equal(orderSchema.safeParse({ ...order, createdAt: '20:42' }).success, false);
  assert.equal(orderSchema.safeParse({ ...order, allowedActions: undefined }).success, false);
  assert.equal(orderSchema.safeParse({ ...order, cancelBlockers: undefined }).success, false);
  assert.equal(orderSchema.safeParse({ ...order, cancelBlockers: ['REFUNDED'] }).success, false);
  assert.equal(orderSchema.safeParse({ ...order, allowedActions: ['CHANGE_ITEMS'] }).success, false); // replaced by cancellation (X7)
});
