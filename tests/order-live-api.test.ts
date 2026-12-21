import assert from 'node:assert/strict';
import test from 'node:test';

// The flag is read when the modules load, so it is set before any of them is imported.
process.env.NEXT_PUBLIC_LIVE_ORDERS = 'true';
process.env.NEXT_PUBLIC_LIVE_PREPARATION = 'true';
const base = 'http://localhost:4000/api/v1';

const { liveOrdersEnabled } = await import('../src/shared/config/env.ts');
const orders = await import('../src/features/orders/api/orders.api.ts');
const { ApiError } = await import('../src/shared/api/api-error.ts');
const { tableAvailable } = await import('../src/features/orders/table-sales-navigation.ts');

type Call = { url: string; init: RequestInit };
function stub(context: test.TestContext, answer: (call: Call) => { body?: unknown; status?: number }) {
  const calls: Call[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    const { body, status = 200 } = answer(call);
    return body === undefined ? new Response(null, { status }) : Response.json(body, { status });
  });
  return calls;
}
const sent = (call: Call) => JSON.parse(String(call.init.body));
const at = '2026-12-05T03:00:00.000Z';
const liveOrder = (over: Record<string, unknown> = {}) => ({
  id: 12, code: 'DH000012', serviceType: 'TAKEAWAY', status: 'OPEN', diningTableId: null, roomRentalId: null, createdInShiftId: 9,
  createdAt: at, updatedAt: at, itemsAmount: 30000, surchargeAmount: 0, roomCharge: 0, totalAmount: 30000, paidAmount: 0,
  refundedAmount: 0, dueAmount: 30000, surcharges: [], roomCharges: [],
  items: [{ id: 1, menuItemId: 7, menuItemName: 'Cà phê', quantity: 1, preparedQuantity: 0, cancelledQuantity: 0, remainingQuantity: 1, status: 'PENDING', unitPrice: 30000, lineTotal: 30000, notes: null, createdAt: at }],
  ...over,
});
const pagination = (page: number, totalPages: number) => ({ page, pageSize: 50, totalItems: totalPages, totalPages });
const lines = [{ menuItemId: 7, quantity: 1, notes: null }];

test.beforeEach(() => orders.resetLiveContextCache());

test('the flag is on for this file', () => {
  assert.equal(liveOrdersEnabled, true);
});

test('a shift answers from GET /shifts/current, and 409 SHIFT_NOT_OPEN means no shift', async (context) => {
  const calls = stub(context, () => ({ body: { revision: 'x', shift: { id: 12, openedAt: at, openingBalance: 500000, employeeId: 1 }, expectedCash: 0 } }));
  assert.deepEqual(await orders.getCurrentShift(), { shift: { id: 12, code: 'CA12', openedAt: at, employeeName: '', openingCash: 500000 } });
  assert.equal(calls[0].url, `${base}/shifts/current`);
  assert.equal(calls[0].init.credentials, 'include');
  context.mock.restoreAll();
  stub(context, () => ({ status: 409, body: { error: { code: 'SHIFT_NOT_OPEN', message: 'No shift.' } } }));
  assert.deepEqual(await orders.getCurrentShift(), { shift: null });
  context.mock.restoreAll();
  stub(context, () => ({ status: 409, body: { error: { code: 'OTHER', message: 'x' } } }));
  await assert.rejects(orders.getCurrentShift(), (error) => error instanceof ApiError && error.code === 'OTHER');
  context.mock.restoreAll();
  stub(context, () => ({ status: 403, body: { error: { code: 'FORBIDDEN', message: 'x' } } }));
  await assert.rejects(orders.getCurrentShift(), (error) => error instanceof ApiError && error.status === 403);
});

test('the menu reads the public catalog, every page, without credentials', async (context) => {
  const calls = stub(context, ({ url }) => {
    if (url.endsWith('/public/menu/categories')) return { body: [{ id: 2, name: 'Cà phê' }] };
    const page = Number(new URL(url).searchParams.get('page'));
    return { body: {
      items: [{ id: page, code: `M${page}`, name: `Món ${page}`, category: { id: 2, name: 'Cà phê' }, unitPrice: 25000, status: 'AVAILABLE', imageUrl: null }],
      pagination: pagination(page, 2), catalogUpdatedAt: null,
    } };
  });
  const menu = await orders.getPosMenu();
  assert.deepEqual(menu.items.map((item) => [item.id, item.categoryId]), [[1, 2], [2, 2]]);
  assert.ok(calls.every((call) => call.url.includes('/public/menu/') && call.init.credentials === 'omit'));
  assert.ok(calls.some((call) => call.url.includes('page=2') && call.url.includes('pageSize=50')));
  assert.ok(calls.every((call) => !call.url.includes('/menu/items') || call.url.includes('/public/menu/items')));
});

test('contexts read active tables and the rentals in use from today\'s availability', async (context) => {
  const calls = stub(context, ({ url }) => url.includes('/tables')
    ? { body: { items: [{ id: 4, areaId: 1, areaName: 'Tầng 1', areaStatus: 'ACTIVE', code: 'A4', seats: 4, status: 'ACTIVE', occupancy: 'VACANT' }], pagination: pagination(1, 1) } }
    : { body: { items: [{ id: 2, code: 'P2', name: 'Phòng 2', busyIntervals: [{ status: 'IN_USE', rentalId: 3, contactName: 'An' }] }], pagination: pagination(1, 1) } });
  const contexts = await orders.getServiceContexts();
  assert.equal(contexts.tables[0].code, 'A4');
  assert.equal(contexts.rentals[0].id, 3);
  const tables = new URL(calls.find((call) => call.url.includes('/tables'))!.url);
  assert.equal(tables.searchParams.get('status'), null, 'inactive tables are read too');
  assert.equal(tables.searchParams.get('pageSize'), '50');
  const rooms = new URL(calls.find((call) => call.url.includes('/rooms/availability'))!.url);
  assert.equal(rooms.searchParams.get('guestCount'), '1');
  assert.match(rooms.searchParams.get('date')!, /^\d{4}-\d{2}-\d{2}$/);
});

test('contexts fill openOrder for occupied tables and every rental, and one failed lookup only empties its own entry', async (context) => {
  const tableRow = (id: number, occupancy: string) => ({ id, areaId: 1, areaName: 'Tầng 1', areaStatus: 'ACTIVE', code: `A${id}`, seats: 4, status: 'ACTIVE', occupancy });
  const interval = (rentalId: number) => ({ status: 'IN_USE', rentalId, contactName: 'An' });
  const calls = stub(context, ({ url }) => {
    if (url.includes('/tables')) return { body: { items: [tableRow(1, 'VACANT'), tableRow(2, 'OCCUPIED'), tableRow(3, 'OCCUPIED')], pagination: pagination(1, 1) } };
    if (url.includes('/rooms/availability')) return { body: { items: [{ id: 2, code: 'P2', name: 'Phòng 2', busyIntervals: [interval(3), interval(4)] }], pagination: pagination(1, 1) } };
    if (url.endsWith('/orders/open?tableId=2')) return { body: { order: liveOrder({ id: 21, code: 'DH000021' }) } };
    if (url.endsWith('/orders/open?tableId=3')) return { status: 500, body: { error: { code: 'INTERNAL', message: 'x' } } };
    if (url.endsWith('/orders/open?rentalId=3')) return { body: { order: liveOrder({ id: 22, code: 'DH000022' }) } };
    return { body: { order: null } };
  });
  const contexts = await orders.getServiceContexts();
  assert.deepEqual(contexts.tables.map((table) => table.openOrder), [null, { id: 21, code: 'DH000021' }, null]);
  assert.deepEqual(contexts.rentals.map((rental) => rental.openOrder), [{ id: 22, code: 'DH000022' }, null]);
  const lookups = calls.map((call) => call.url).filter((url) => url.includes('/orders/open'));
  assert.equal(lookups.length, 4, 'the vacant table is not asked');
  assert.ok(!lookups.some((url) => url.endsWith('tableId=1')));
});

test('POST /orders sends each strict body and keeps the request id', async (context) => {
  const calls = stub(context, () => ({ status: 201, body: { order: liveOrder(), created: true } }));
  const result = await orders.placeOrder({ context: { serviceType: 'TAKEAWAY' }, lines, requestId: 'req-1' });
  assert.equal(result.created, true);
  assert.equal(result.order.code, 'DH000012');
  assert.equal(calls[0].url, `${base}/orders`);
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(sent(calls[0]), { serviceType: 'TAKEAWAY', lines, requestId: 'req-1' });

  await orders.placeOrder({ context: { serviceType: 'STUDY_ROOM', rentalId: 3 }, lines, requestId: 'req-2' });
  assert.deepEqual(sent(calls[1]), { serviceType: 'STUDY_ROOM', roomRentalId: 3, lines, requestId: 'req-2' });
});

test('a dine-in order is named from the loaded table list and a replay answers 200', async (context) => {
  const dineIn = liveOrder({ serviceType: 'DINE_IN', diningTableId: 4 });
  const calls = stub(context, ({ url, init }) => url.includes('/tables')
    ? { body: { items: [{ id: 4, areaId: 1, areaName: 'Tầng 1', areaStatus: 'ACTIVE', code: 'A4', seats: 4, status: 'ACTIVE', occupancy: 'OCCUPIED' }], pagination: pagination(1, 1) } }
    : init.method === 'POST' ? { status: 200, body: { order: dineIn, created: false } } : { body: dineIn });
  // A read waits for the list and loads it; the write after it reuses what is loaded.
  assert.deepEqual((await orders.getOrder(12)).table, { id: 4, code: 'A4', areaName: 'Tầng 1' });
  const result = await orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 4 }, lines, requestId: 'req-3' });
  assert.equal(result.created, false);
  assert.deepEqual(result.order.table, { id: 4, code: 'A4', areaName: 'Tầng 1' });
  assert.deepEqual(sent(calls.find((call) => call.init.method === 'POST')!), { serviceType: 'DINE_IN', diningTableId: 4, lines, requestId: 'req-3' });
});

test('add-on items post to the order and read the wrapped order', async (context) => {
  const calls = stub(context, () => ({ status: 201, body: { order: liveOrder() } }));
  const order = await orders.addOrderItems(12, { lines, requestId: 'req-4' });
  assert.equal(order.id, 12);
  assert.equal(calls[0].url, `${base}/orders/12/items`);
  assert.deepEqual(sent(calls[0]), { lines, requestId: 'req-4' });
});

test('an order is read unwrapped and an open order wrapped; takeaway has no open-order lookup', async (context) => {
  const calls = stub(context, ({ url }) => url.includes('/orders/open') ? { body: { order: null } } : { body: liveOrder() });
  assert.equal((await orders.getOrder(12)).code, 'DH000012');
  assert.equal(calls[0].url, `${base}/orders/12`);
  assert.equal(await orders.getOpenOrder({ serviceType: 'DINE_IN', tableId: 4 }), null);
  assert.equal(calls[1].url, `${base}/orders/open?tableId=4`);
  assert.equal(await orders.getOpenOrder({ serviceType: 'STUDY_ROOM', rentalId: 3 }), null);
  assert.equal(calls[2].url, `${base}/orders/open?rentalId=3`);
  assert.equal(await orders.getOpenOrder({ serviceType: 'TAKEAWAY' }), null);
  assert.equal(calls.length, 3);
});

test('an error code from the server reaches the caller', async (context) => {
  stub(context, () => ({ status: 422, body: { error: { code: 'AREA_UNAVAILABLE', message: 'x' } } }));
  await assert.rejects(orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 4 }, lines, requestId: 'r' }), (error) => error instanceof ApiError && error.code === 'AREA_UNAVAILABLE' && error.status === 422);
});

test('a list longer than the page limit is an error, not a cut-off list', async (context) => {
  stub(context, () => ({ body: { items: [], pagination: pagination(1, 41) } }));
  await assert.rejects(orders.getServiceContexts(), /more than/);
});

test('an inactive table or area is listed but not available for service', async (context) => {
  const row = (id: number, status: string, areaStatus: string) => ({ id, areaId: 1, areaName: 'Tầng 1', areaStatus, code: `A${id}`, seats: 4, status, occupancy: 'VACANT' });
  stub(context, ({ url }) => url.includes('/tables')
    ? { body: { items: [row(1, 'ACTIVE', 'ACTIVE'), row(2, 'INACTIVE', 'ACTIVE'), row(3, 'ACTIVE', 'INACTIVE')], pagination: pagination(1, 1) } }
    : { body: { items: [], pagination: pagination(1, 1) } });
  const { tables } = await orders.getServiceContexts();
  assert.deepEqual(tables.map(tableAvailable), [true, false, false]);
});

test('a write answers without waiting for the table list', async (context) => {
  context.mock.method(globalThis, 'fetch', async (url: string) => {
    if (String(url).includes('/tables')) return new Promise<Response>(() => undefined);
    return Response.json({ order: liveOrder({ serviceType: 'DINE_IN', diningTableId: 4 }), created: true }, { status: 201 });
  });
  const result = await Promise.race([
    orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId: 4 }, lines, requestId: 'req-5' }),
    new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 500)),
  ]);
  assert.notEqual(result, 'hung');
  assert.deepEqual((result as { order: { table: unknown } }).order.table, { id: 4, code: 'Bàn #4', areaName: '' });
});
