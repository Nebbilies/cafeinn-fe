import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, skipToken } from '@tanstack/react-query';
import { resetFixtureBackend } from '../src/features/room-bookings/api/fixture-backend.ts';
import { getRoomRental } from '../src/features/room-bookings/api/staff-room-rentals.api.ts';
import { getRoomSchedule } from '../src/features/room-bookings/api/staff-room-bookings.api.ts';
import { parseTime, toInstant } from '../src/features/room-bookings/room-schedule.ts';
import {
  addOrderItems, cancelOrder, cancelOrderItem, getCurrentShift, getOpenOrder, getOrder, getPosMenu, getServiceContexts, placeOrder,
} from '../src/features/orders/api/orders.api.ts';
import {
  currentShiftQueryOptions, openOrderQueryOptions, orderCacheEntries, orderErrorKey, orderKeys, orderQueryOptions, staleDataOf, tableOrdersQueryOptions,
} from '../src/features/orders/api/orders.queries.ts';
import { getPreparationOrder, getPreparationQueue, prepareItems } from '../src/features/orders/api/preparation.api.ts';
import { preparationKeys, preparationQueueQueryOptions } from '../src/features/orders/api/preparation.queries.ts';
import { OrderError } from '../src/features/orders/api/order-error.ts';
import { fixtureShiftStorageKey, readFixtureShiftMode } from '../src/features/shifts/fixture.ts';
import { ApiError } from '../src/shared/api/api-error.ts';

const today = '2026-12-05';
const at = (time: string) => toInstant(today, parseTime(time));
const pending = { tab: 'pending', search: '', serviceType: null } as const;

test('every order and preparation endpoint resolves to parsed data through the shared fixture', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  assert.ok((await getCurrentShift()).shift);
  const menu = await getPosMenu();
  const coffee = menu.items.find((item) => item.name === 'Cà phê sữa')!;
  const contexts = await getServiceContexts();
  assert.equal(contexts.tables.length, 36);
  const p02 = contexts.rentals.find((rental) => rental.room.code === 'P02')!;
  assert.ok(p02.openOrder); // the seeded room order

  const room = await placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: p02.id }, lines: [{ menuItemId: coffee.id, quantity: 2, notes: null }], requestId: 'api-1' });
  assert.deepEqual([room.created, room.order.id], [false, p02.openOrder.id]);
  assert.equal((await getOpenOrder({ serviceType: 'STUDY_ROOM', rentalId: p02.id }))?.id, room.order.id);
  // BH10 reads the same order ("Tiền món").
  assert.equal((await getRoomRental(p02.id)).order?.itemsAmount, room.order.amounts.items);

  const takeaway = await placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [{ menuItemId: coffee.id, quantity: 1, notes: null }], requestId: 'api-2' });
  const more = await addOrderItems(takeaway.order.id, { lines: [{ menuItemId: coffee.id, quantity: 1, notes: 'Ít đá' }], requestId: 'api-3' });
  assert.equal(more.items.length, 2);
  const reduced = await cancelOrderItem(takeaway.order.id, more.items[1].id, { quantity: 1, reason: 'Nhập nhầm', requestId: 'api-4' });
  assert.deepEqual(reduced.items.map((item) => item.status), ['PENDING', 'CANCELLED']); // two lines remain (X7)
  assert.equal((await getOrder(takeaway.order.id)).code, takeaway.order.code);

  const queue = await getPreparationQueue(pending);
  assert.ok(queue.items.some((item) => item.orderId === takeaway.order.id));
  const detail = await getPreparationOrder(takeaway.order.id);
  const done = await prepareItems(takeaway.order.id, { operationId: 'api-5', all: true, throughOrderItemId: detail.items.at(-1)!.id });
  assert.deepEqual([detail.pendingUnits, done.order.pendingUnits, done.alreadyProcessed], [1, 0, false]);
  assert.equal((await prepareItems(takeaway.order.id, { operationId: 'api-5', all: true, throughOrderItemId: detail.items.at(-1)!.id })).alreadyProcessed, true);

  await assert.rejects(getOrder(999), (error: unknown) => error instanceof OrderError && error.code === 'ORDER_NOT_FOUND');
  await assert.rejects(getPreparationOrder(999), (error: unknown) => error instanceof OrderError && error.code === 'PREPARATION_ORDER_NOT_FOUND');
});

test('the demo seed shows an overdue order, a paid order still being prepared and a finished order', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const queue = await getPreparationQueue(pending);
  const first = queue.items[0];
  assert.ok(Date.parse(first.deadlineAt!) <= Date.parse(at('10:10'))); // overdue at load
  assert.ok(queue.items.some((item) => item.status === 'PAID'));
  assert.ok(queue.items.some((item) => item.serviceType === 'STUDY_ROOM' && item.location?.startsWith('P02')));
  assert.ok(queue.items.some((item) => item.serviceType === 'TAKEAWAY'));
  const large = await getPreparationOrder(queue.items.find((item) => item.location === 'B12')!.orderId);
  assert.equal(large.items.length, 18);
  assert.ok((await getPreparationQueue({ ...pending, tab: 'prepared' })).items.length >= 1);
  // The rental flow keeps working: P05's paid order has no items, so its room can still be confirmed ready.
  const schedule = await getRoomSchedule({ date: today, guestCount: 1, pageSize: 50 });
  const p05 = schedule.items.find((room) => room.code === 'P05')!.busyIntervals[0].rentalId!;
  assert.deepEqual((await getRoomRental(p05)).readyBlockers, []);
});

test('order and preparation reads honour an aborted signal', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const controller = new AbortController();
  controller.abort();
  for (const read of [getCurrentShift, getPosMenu, getServiceContexts]) await assert.rejects(read(controller.signal), { name: 'AbortError' });
  await assert.rejects(getOrder(1, controller.signal), { name: 'AbortError' });
  await assert.rejects(getOpenOrder({ serviceType: 'DINE_IN', tableId: 1 }, controller.signal), { name: 'AbortError' });
  await assert.rejects(getPreparationQueue(pending, controller.signal), { name: 'AbortError' });
  await assert.rejects(getPreparationOrder(1, controller.signal), { name: 'AbortError' });
  await assert.rejects(cancelOrderItem(1, 1, { quantity: 1, reason: 'Nhập nhầm', requestId: 'abort-1' }, controller.signal), { name: 'AbortError' });
  await assert.rejects(cancelOrder(1, { reason: 'Nhập nhầm', requestId: 'abort-2' }, controller.signal), { name: 'AbortError' });
});

test('BL-062 cancellation endpoints parse the order and keep the error details', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const coffee = (await getPosMenu()).items.find((item) => item.name === 'Cà phê sữa')!;
  const { order } = await placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines: [{ menuItemId: coffee.id, quantity: 2, notes: null }], requestId: 'cancel-api-1' });
  await assert.rejects(
    cancelOrderItem(order.id, order.items[0].id, { quantity: 3, reason: 'Nhập nhầm', requestId: 'cancel-api-2' }),
    (error: unknown) => error instanceof OrderError && error.code === 'CANCEL_QUANTITY_EXCEEDED' && error.remainingQuantity === 2,
  );
  const cancelled = await cancelOrder(order.id, { reason: 'Khách đổi ý', requestId: 'cancel-api-3' });
  assert.deepEqual([cancelled.status, cancelled.cancelBlockers, cancelled.allowedActions], ['CANCELLED', [], []]);
});

test('query keys are private and include every input', () => {
  assert.deepEqual(orderKeys.detail(7), ['private', 'orders', 'detail', 7]);
  assert.deepEqual(orderKeys.open({ serviceType: 'DINE_IN', tableId: 4 }), ['private', 'orders', 'open', 'DINE_IN', 4]);
  assert.deepEqual(orderKeys.open({ serviceType: 'STUDY_ROOM', rentalId: 4 }), ['private', 'orders', 'open', 'STUDY_ROOM', 4]);
  assert.deepEqual(orderKeys.shift, ['private', 'cashier-shifts', 'current']);
  assert.deepEqual(preparationKeys.list({ tab: 'prepared', search: 'b01', serviceType: 'DINE_IN' }), ['private', 'preparation-queue', 'list', { tab: 'prepared', search: 'b01', serviceType: 'DINE_IN' }]);
  assert.deepEqual(preparationKeys.detail(3), ['private', 'preparation-queue', 'detail', 3]);
  for (const key of [orderKeys.menu, orderKeys.contexts, orderKeys.openAll, preparationKeys.all, preparationKeys.lists]) assert.equal(key[0], 'private');
});

test('refresh intervals follow how fast the data change', () => {
  assert.equal(preparationQueueQueryOptions(pending).refetchInterval, 10_000);
  assert.equal(orderQueryOptions(1).refetchInterval, 15_000);
  assert.equal(openOrderQueryOptions({ serviceType: 'DINE_IN', tableId: 1 }).refetchInterval, 15_000);
  assert.equal(currentShiftQueryOptions().refetchInterval, 60_000);
});

test('table history is isolated by sales session and skipped without sales access', async () => {
  resetFixtureBackend(() => new Date(at('10:10')));
  const a = { sessionGeneration: 'staff-a', permissions: ['sales.manage'] };
  const b = { ...a, sessionGeneration: 'staff-b' };
  const historyA = tableOrdersQueryOptions(4, a);
  const historyB = tableOrdersQueryOptions(4, b);
  const client = new QueryClient();

  const history = await client.fetchQuery(historyA);
  assert.deepEqual(historyB.queryKey, [...orderKeys.tableOrdersAll, b.sessionGeneration, 4]);
  assert.equal(client.getQueryData(historyA.queryKey), history);
  assert.equal(client.getQueryData(historyB.queryKey), undefined);
  assert.equal(tableOrdersQueryOptions(4, { ...b, permissions: [] }).queryFn, skipToken);
  assert.equal(tableOrdersQueryOptions(4, null).queryFn, skipToken);
  assert.equal(tableOrdersQueryOptions(null, b).queryFn, skipToken);
});

test('error codes map to translation keys and to the data they make stale', () => {
  assert.equal(orderErrorKey(new OrderError(409, 'SHIFT_NOT_OPEN')), 'orders.apiErrors.SHIFT_NOT_OPEN');
  assert.equal(orderErrorKey(new ApiError(500, 'BOOM')), 'orders.apiErrors.generic');
  assert.equal(orderErrorKey(new Error('network')), 'orders.apiErrors.generic');
  assert.deepEqual(staleDataOf('SHIFT_NOT_OPEN'), ['shift']);
  assert.deepEqual(staleDataOf('MENU_ITEM_UNAVAILABLE'), ['menu']);
  assert.deepEqual(staleDataOf('RENTAL_NOT_IN_USE'), ['contexts', 'order']);
  assert.deepEqual(staleDataOf('ORDER_ALREADY_PAID'), ['order']);
  for (const code of ['CANCEL_QUANTITY_EXCEEDED', 'ORDER_NOT_CANCELLABLE', 'ORDER_CANCELLED']) {
    assert.deepEqual(staleDataOf(code), ['order']);
    assert.equal(orderErrorKey(new OrderError(409, code)), `orders.apiErrors.${code}`);
  }
  assert.deepEqual(staleDataOf(null), []);
});

test('D20 the shift flag: "closed" and "none" start without a shift; a missing value or a storage error leaves it open', () => {
  const storage = (value: string | null) => () => ({ getItem: (key: string) => (key === fixtureShiftStorageKey ? value : null) });
  assert.equal(fixtureShiftStorageKey, 'cafeinn.fixture.shift');
  assert.equal(readFixtureShiftMode(storage('closed')), 'closed');
  assert.equal(readFixtureShiftMode(storage('none')), 'none');
  assert.equal(readFixtureShiftMode(storage(null)), 'open');
  assert.equal(readFixtureShiftMode(storage('open')), 'open');
  assert.equal(readFixtureShiftMode(storage('fail-close')), 'open'); // S11: the shift is open, its next close fails
  assert.equal(readFixtureShiftMode(() => undefined), 'open');
  assert.equal(readFixtureShiftMode(() => { throw new DOMException('blocked', 'SecurityError'); }), 'open');
  assert.equal(readFixtureShiftMode(() => ({ getItem: () => { throw new Error('quota'); } })), 'open');
});

test('an order write fills the detail and, for a table or room, the open-order entry the cart reads', () => {
  const order = { id: 7, status: 'OPEN' } as Parameters<typeof orderCacheEntries>[0];
  assert.deepEqual(orderCacheEntries(order, { serviceType: 'DINE_IN', tableId: 4 }), [
    [orderKeys.detail(7), order],
    [orderKeys.open({ serviceType: 'DINE_IN', tableId: 4 }), order],
  ]);
  assert.deepEqual(orderCacheEntries(order, { serviceType: 'STUDY_ROOM', rentalId: 2 })[1], [orderKeys.open({ serviceType: 'STUDY_ROOM', rentalId: 2 }), order]);
  const paid = { ...order, status: 'PAID' } as typeof order;
  assert.deepEqual(orderCacheEntries(paid, { serviceType: 'DINE_IN', tableId: 4 })[1], [orderKeys.open({ serviceType: 'DINE_IN', tableId: 4 }), null]);
  assert.deepEqual(orderCacheEntries(order, { serviceType: 'TAKEAWAY' }), [[orderKeys.detail(7), order]]);
  assert.deepEqual(orderCacheEntries(order), [[orderKeys.detail(7), order]]);
});
