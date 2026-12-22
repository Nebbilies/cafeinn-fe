import assert from 'node:assert/strict';
import test from 'node:test';
import { liveOrderSchema, liveMenuPageSchema, liveRentalAvailabilityPageSchema, liveTablePageSchema } from '../src/features/orders/schemas/order-live.schema.ts';
import { orderSchema } from '../src/features/orders/schemas/order.schema.ts';
import {
  liveAddItemsBody, liveAllowedActions, liveOrderEntryBody, mapLiveMenu, mapLiveOrder, mapLiveRentals, mapLiveShift, mapLiveTables, vietnamDateOf,
} from '../src/features/orders/api/orders.adapter.ts';
import { createRequestIdKeeper } from '../src/features/orders/order-request-id.ts';
import { ApiError } from '../src/shared/api/api-error.ts';

const at = '2026-12-05T03:00:00.000Z';
const pagination = { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 };
const line = (over: Record<string, unknown> = {}) => ({
  id: 1, menuItemId: 7, menuItemName: 'Cà phê sữa', quantity: 3, preparedQuantity: 1, cancelledQuantity: 0, remainingQuantity: 2,
  status: 'PENDING', unitPrice: 30000, lineTotal: 90000, notes: null, createdAt: at, ...over,
});
const order = (over: Record<string, unknown> = {}) => liveOrderSchema.parse({
  id: 12, code: 'DH000012', serviceType: 'DINE_IN', status: 'OPEN', diningTableId: 4, roomRentalId: null, createdInShiftId: 9,
  createdAt: at, updatedAt: at, itemsAmount: 90000, surchargeAmount: 20000, roomCharge: 50000, totalAmount: 160000,
  paidAmount: 0, refundedAmount: 0, dueAmount: 160000,
  surcharges: [{ id: 5, amount: 20000 }], roomCharges: [{ rentalId: 3, roomId: 2, amount: 50000 }], items: [line()], ...over,
});
const table = (id: number) => ({
  id, code: `A${id}`, seats: 4, status: 'ACTIVE' as const, occupancy: 'VACANT' as const, openOrder: null, visitId: null, latestPaidOrder: null,
  hasOrderHistory: false, area: { id: 1, name: 'Tầng 1', kind: 'REGULAR' as const, status: 'ACTIVE' as const },
});

test('an order with items, a surcharge and a room charge maps to the POS order', () => {
  const mapped = mapLiveOrder(order(), { tables: [table(4)] });
  assert.doesNotThrow(() => orderSchema.parse(mapped));
  assert.equal(mapped.shiftId, 9);
  assert.deepEqual(mapped.table, { id: 4, code: 'A4', areaName: 'Tầng 1' });
  assert.deepEqual(mapped.amounts, { items: 90000, surcharges: 20000, roomCharge: 50000, total: 160000, paid: 0, due: 160000, refunded: 0 });
  assert.deepEqual(mapped.surcharges, [{ id: 5, label: 'orders.amounts.eventSurcharge', unitPrice: 20000, quantity: 1, amount: 20000 }]);
  assert.deepEqual(mapped.preparation, { pendingUnits: 2, preparedUnits: 1, cancelledUnits: 0 });
  assert.equal(mapped.items[0].menuItem.name, 'Cà phê sữa');
  assert.equal(mapped.items[0].amount, 90000);
  assert.equal(mapped.items[0].minQuantity, 1);
  assert.equal(mapped.items[0].refundHeldQuantity, 0);
  assert.equal(mapped.items[0].refundedQuantity, 0);
  assert.deepEqual(mapped.allowedActions, ['ADD_ITEMS', 'PAY']);
  assert.deepEqual(mapped.cancelBlockers, []);
});

test('an unknown table falls back to its id and a missing rental to null', () => {
  assert.deepEqual(mapLiveOrder(order({ diningTableId: 8 })).table, { id: 8, code: 'Bàn #8', areaName: '' });
  const room = mapLiveOrder(order({ serviceType: 'STUDY_ROOM', diningTableId: null, roomRentalId: 3 }));
  assert.equal(room.table, null);
  assert.equal(room.rental, null);
});

test('a rental in the list gives the order its room and booking', () => {
  const rental = { id: 3, room: { id: 2, code: 'P2', name: 'Phòng 2' }, booking: { id: 6, code: 'BK6' }, contactName: 'An', openOrder: null };
  const mapped = mapLiveOrder(order({ serviceType: 'STUDY_ROOM', diningTableId: null, roomRentalId: 3 }), { rentals: [rental] });
  assert.deepEqual(mapped.rental, { id: 3, room: rental.room, booking: rental.booking });
});

test('an order with no items keeps its other amounts and no preparation', () => {
  const mapped = mapLiveOrder(order({ items: [], itemsAmount: 0, totalAmount: 70000, dueAmount: 70000 }));
  assert.doesNotThrow(() => orderSchema.parse(mapped));
  assert.deepEqual(mapped.items, []);
  assert.deepEqual(mapped.preparation, { pendingUnits: 0, preparedUnits: 0, cancelledUnits: 0 });
  assert.equal(mapped.amounts.total, 70000);
});

test('a partly cancelled line keeps the counts the schema checks', () => {
  const mapped = mapLiveOrder(order({
    items: [line({ quantity: 4, preparedQuantity: 1, cancelledQuantity: 1, remainingQuantity: 2, lineTotal: 90000 }), line({ id: 2, quantity: 2, preparedQuantity: 0, cancelledQuantity: 2, remainingQuantity: 0, status: 'CANCELLED', lineTotal: 0 })],
  }));
  assert.doesNotThrow(() => orderSchema.parse(mapped));
  assert.equal(mapped.items[0].minQuantity, 2);
  assert.equal(mapped.items[1].status, 'CANCELLED');
  assert.deepEqual(mapped.preparation, { pendingUnits: 2, preparedUnits: 1, cancelledUnits: 3 });
});

test('payment state and allowed actions follow the order status', () => {
  assert.equal(mapLiveOrder(order()).paymentState, 'UNPAID');
  assert.equal(mapLiveOrder(order({ status: 'PAID', paidAmount: 160000, dueAmount: 0 })).paymentState, 'PAID');
  assert.equal(mapLiveOrder(order({ status: 'CANCELLED' })).paymentState, 'CANCELLED');
  assert.deepEqual(liveAllowedActions('OPEN'), ['ADD_ITEMS', 'PAY']);
  assert.deepEqual(liveAllowedActions('PAID'), []);
  assert.deepEqual(liveAllowedActions('CANCELLED'), []);
});

test('the shift gets a code from its id, no employee and its opening balance', () => {
  assert.deepEqual(mapLiveShift({ id: 12, openedAt: at, openingBalance: 500000 }), { id: 12, code: 'CA12', openedAt: at, employeeName: '', openingCash: 500000 });
});

test('menu pages merge and the category object becomes categoryId', () => {
  const page = (id: number, number: number) => liveMenuPageSchema.parse({
    items: [{ id, name: `Món ${id}`, category: { id: 2, name: 'Cà phê' }, unitPrice: 25000, status: 'AVAILABLE' }],
    pagination: { ...pagination, page: number, totalItems: 2, totalPages: 2 },
  });
  const menu = mapLiveMenu([{ id: 2, name: 'Cà phê' }], [page(1, 1), page(2, 2)]);
  assert.deepEqual(menu.items.map((item) => [item.id, item.categoryId]), [[1, 2], [2, 2]]);
  assert.deepEqual(menu.categories, [{ id: 2, name: 'Cà phê' }]);
});

test('tables map to POS tables without order or visit data', () => {
  const tables = mapLiveTables([liveTablePageSchema.parse({
    items: [{ id: 4, areaId: 1, areaName: 'Tầng 1', areaStatus: 'ACTIVE', code: 'A4', seats: 4, status: 'ACTIVE', occupancy: 'OCCUPIED' }], pagination,
  })]);
  assert.deepEqual(tables[0], { ...table(4), occupancy: 'OCCUPIED' });
});

test('only IN_USE intervals with a rental id become rentals, once each', () => {
  const rentals = mapLiveRentals([liveRentalAvailabilityPageSchema.parse({
    items: [
      { id: 2, code: 'P2', name: 'Phòng 2', busyIntervals: [
        { status: 'IN_USE', rentalId: 3, bookingId: 6, bookingCode: 'BK6', contactName: 'An' },
        { status: 'IN_USE', rentalId: 3, contactName: 'An' },
        { status: 'HELD', bookingId: 7, bookingCode: 'BK7', contactName: 'Bình' },
      ] },
      { id: 3, code: 'P3', name: 'Phòng 3', busyIntervals: [{ status: 'IN_USE', rentalId: 4, contactName: null }] },
    ], pagination,
  })]);
  assert.deepEqual(rentals, [
    { id: 3, room: { id: 2, code: 'P2', name: 'Phòng 2' }, booking: { id: 6, code: 'BK6' }, contactName: 'An', openOrder: null },
    { id: 4, room: { id: 3, code: 'P3', name: 'Phòng 3' }, booking: null, contactName: '', openOrder: null },
  ]);
});

test('each service type sends only its own context field and no extra keys', () => {
  const lines = [{ menuItemId: 7, quantity: 2, notes: null }];
  assert.deepEqual(liveOrderEntryBody({ serviceType: 'DINE_IN', tableId: 4 }, lines, 'r1'), { serviceType: 'DINE_IN', diningTableId: 4, lines, requestId: 'r1' });
  assert.deepEqual(liveOrderEntryBody({ serviceType: 'STUDY_ROOM', rentalId: 3 }, lines, 'r2'), { serviceType: 'STUDY_ROOM', roomRentalId: 3, lines, requestId: 'r2' });
  assert.deepEqual(liveOrderEntryBody({ serviceType: 'TAKEAWAY' }, lines, 'r3'), { serviceType: 'TAKEAWAY', lines, requestId: 'r3' });
  assert.deepEqual(liveAddItemsBody([{ menuItemId: 7, quantity: 1, notes: 'ít đá', extra: 1 } as never], 'r4'), { lines: [{ menuItemId: 7, quantity: 1, notes: 'ít đá' }], requestId: 'r4' });
});

test('the availability date is today in Ho Chi Minh time', () => {
  assert.equal(vietnamDateOf(new Date('2026-12-05T18:30:00.000Z')), '2026-12-06');
  assert.equal(vietnamDateOf(new Date('2026-12-05T16:59:00.000Z')), '2026-12-05');
});

test('the request id survives ambiguous responses and resets after a definitive rejection or success', () => {
  let n = 0;
  const keeper = createRequestIdKeeper(() => `id-${++n}`);
  const context = { serviceType: 'DINE_IN', tableId: 4 } as const;
  const lines = [{ menuItemId: 7, quantity: 1, notes: null }];
  assert.equal(keeper.take(context, lines), 'id-1');
  keeper.settle(new TypeError('network'));
  assert.equal(keeper.take(context, [...lines]), 'id-1');
  for (const status of [408, 429, 500, 504]) {
    keeper.settle(new ApiError(status, 'REQUEST_FAILED'));
    assert.equal(keeper.take(context, lines), 'id-1');
  }
  assert.equal(keeper.take(context, [{ ...lines[0], quantity: 2 }]), 'id-2');
  assert.equal(keeper.take({ serviceType: 'DINE_IN', tableId: 5 }, [{ ...lines[0], quantity: 2 }]), 'id-3');
  keeper.settle(new ApiError(409, 'MENU_ITEM_UNAVAILABLE'));
  assert.equal(keeper.take({ serviceType: 'DINE_IN', tableId: 5 }, [{ ...lines[0], quantity: 2 }]), 'id-4');
  keeper.settle();
  assert.equal(keeper.take({ serviceType: 'DINE_IN', tableId: 5 }, [{ ...lines[0], quantity: 2 }]), 'id-5');
  keeper.settle(new ApiError(400, 'INVALID_INPUT'));
  assert.equal(keeper.take({ serviceType: 'DINE_IN', tableId: 5 }, [{ ...lines[0], quantity: 2 }]), 'id-6');
});
