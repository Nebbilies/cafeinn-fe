import assert from 'node:assert/strict';
import test from 'node:test';
import { isCancelledError, MutationObserver, QueryClient } from '@tanstack/react-query';

// The flag is read when the modules load, so it is set before any of them is imported.
process.env.NEXT_PUBLIC_LIVE_ROOMS = 'true';
process.env.NEXT_PUBLIC_LIVE_ORDERS = 'true';
process.env.NEXT_PUBLIC_LIVE_PREPARATION = 'true';
const base = 'http://localhost:4000/api/v1';

const { ApiError } = await import('../src/shared/api/api-error.ts');
const rentals = await import('../src/features/room-bookings/api/staff-room-rentals.api.ts');
const { errorMoveReason, errorReadyBlockers, isUnknownOutcome, roomBookingKeys } = await import('../src/features/room-bookings/api/room-bookings.queries.ts');
const writes = await import('../src/features/room-bookings/api/room-rental-mutations.queries.ts');
const { roomRentalKeys, roomRentalQueryOptions } = await import('../src/features/room-bookings/api/room-rentals.queries.ts');
const { sessionQuery } = await import('../src/features/auth/api/auth.api.ts');
const { orderKeys } = await import('../src/features/orders/index.ts');
const { shiftKeys } = await import('../src/features/shifts/api/shifts.queries.ts');

type Call = { url: string; init: RequestInit };

/** Stubs fetch: every call is recorded and answered by `answer`. */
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
const sent = (call: Call) => (call.init.body === undefined ? undefined : JSON.parse(String(call.init.body)));
const headerOf = (call: Call, name: string) => new Headers(call.init.headers).get(name);

// Rentals exactly as the backend serves them: the order has no `paymentState`, instants end in `Z`.
const order = { id: 3, code: 'DH003', status: 'OPEN', roomCharge: 120_000, itemsAmount: 35_000, paidAmount: 0, total: 155_000 };
const inUse = {
  id: 41, room: { id: 2, code: 'P02', name: 'Phòng Gỗ' }, booking: { id: 15, code: 'DP015' }, checkInType: 'BOOKED',
  contactName: 'Nguyễn Lan', phone: '0922223333', guestCount: 3,
  checkedInAt: '2026-12-05T02:30:00.000Z', expectedCheckoutAt: '2026-12-05T04:30:00.000Z', checkedOutAt: null,
  snapshot: { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 },
  status: 'IN_USE', endReason: null, movedFromRentalId: null, movedToRentalId: null, overstay: false,
  estimatedAmount: 120_000, billing: null, order: null, readyBlockers: [], allowedActions: ['EXTEND', 'MOVE', 'CHECK_OUT'],
};
const checkedOut = {
  ...inUse, status: 'CHECKED_OUT', endReason: 'CHECKED_OUT', checkedOutAt: '2026-12-05T04:00:00.000Z',
  billing: { actualMinutes: 90, billableMinutes: 90, amount: 120_000 }, order, readyBlockers: ['ORDER_UNPAID'], allowedActions: [],
};
const completed = { ...checkedOut, status: 'COMPLETED', order: { ...order, status: 'PAID', paidAmount: 155_000 }, readyBlockers: [] };
const moved = { ...checkedOut, endReason: 'MOVED', movedToRentalId: 42, readyBlockers: [], allowedActions: ['CONFIRM_READY'] };
const continued = { ...inUse, id: 42, room: { id: 6, code: 'P06', name: 'Phòng Mây' }, movedFromRentalId: 41, order };

const staff = (id = 1, sessionGeneration = 'first') => ({
  id, sessionGeneration, fullName: 'Staff', roles: [], permissions: ['rooms.manage'],
});

function cache(context: test.TestContext, session: ReturnType<typeof staff> | null = staff()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  client.setQueryData(sessionQuery.queryKey, session);
  context.after(() => client.clear());
  return client;
}

const commands = {
  checkIn: (client: QueryClient) => new MutationObserver(client, writes.checkInOptions(client)).mutate({ bookingId: 15, guestCount: 3 }),
  walkIn: (client: QueryClient) => new MutationObserver(client, writes.walkInOptions(client)).mutate({
    roomId: 8, expectedCheckoutAt: inUse.expectedCheckoutAt, contactName: 'Guest', phone: '0912345678', guestCount: 2,
  }),
  extend: (client: QueryClient) => new MutationObserver(client, writes.extendOptions(client)).mutate({ id: 41, expectedCheckoutAt: inUse.expectedCheckoutAt }),
  move: (client: QueryClient) => new MutationObserver(client, writes.moveOptions(client)).mutate({ id: 41, roomId: 6 }),
  checkout: (client: QueryClient) => new MutationObserver(client, writes.checkoutOptions(client)).mutate(41),
  ready: (client: QueryClient) => new MutationObserver(client, writes.readyOptions(client)).mutate(41),
};

test('each rental write drops cache side effects when its issuing session logs in again', async (context) => {
  for (const [operation, submit] of Object.entries(commands)) {
    for (const succeeds of [true, false]) {
      const client = cache(context);
      const started = Promise.withResolvers<void>();
      const response = Promise.withResolvers<Response>();
      const fetch = context.mock.method(globalThis, 'fetch', () => { started.resolve(); return response.promise; });
      const invalidate = context.mock.method(client, 'invalidateQueries');
      const cancel = context.mock.method(client, 'cancelQueries');
      const previewKey = roomRentalKeys.checkoutPreview(41);
      client.setQueryData(previewKey, 'preview from the current session');

      const pending = submit(client);
      const settled = succeeds ? pending : assert.rejects(pending, ApiError);
      await started.promise;
      client.setQueryData(sessionQuery.queryKey, staff(1, 'second'));
      response.resolve(succeeds ? Response.json(operation === 'move' ? { from: moved, to: continued } : checkedOut)
        : Response.json({ error: { code: 'SERVICE_UNAVAILABLE' } }, { status: 503 }));
      await settled;

      assert.equal(invalidate.mock.callCount(), 0, operation);
      assert.equal(cancel.mock.callCount(), 0, operation);
      assert.equal(client.getQueryData(roomRentalKeys.detail(41)), undefined, operation);
      assert.equal(client.getQueryData(roomRentalKeys.detail(42)), undefined, operation);
      assert.equal(client.getQueryData(previewKey), 'preview from the current session', operation);
      fetch.mock.restore();
    }
  }
});

test('checkout with no issuing session leaves the cache alone', async (context) => {
  const client = cache(context, null);
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  const previewKey = roomRentalKeys.checkoutPreview(41);
  client.setQueryData(previewKey, 'preview');
  context.mock.method(globalThis, 'fetch', () => { started.resolve(); return response.promise; });
  const pending = commands.checkout(client);
  await started.promise;
  client.setQueryData(sessionQuery.queryKey, staff());
  response.resolve(Response.json(checkedOut));
  await pending;
  assert.equal(client.getQueryData(roomRentalKeys.detail(41)), undefined);
  assert.equal(client.getQueryData(previewKey), 'preview');
});

test('transfer cancels both exact detail reads before installing the results for the same staff session', async (context) => {
  const client = cache(context);
  const stale = Promise.withResolvers<Response>();
  const signals: AbortSignal[] = [];
  context.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    if (url.endsWith('/move')) return Promise.resolve(Response.json({ from: moved, to: continued }));
    signals.push(init.signal!);
    return stale.promise;
  });
  const reads = [41, 42].map((id) => assert.rejects(client.fetchQuery(roomRentalQueryOptions(id)), isCancelledError));
  const derivedKey = [...roomRentalKeys.detail(41), 'extra'];
  const derivedResponse = Promise.withResolvers<string>();
  const derived = client.fetchQuery({ queryKey: derivedKey, queryFn: () => derivedResponse.promise });
  const result = await commands.move(client);
  stale.resolve(Response.json(inUse));
  derivedResponse.resolve('derived');
  await Promise.all(reads);
  assert.equal(await derived, 'derived');
  assert.equal(signals.length, 2);
  assert.ok(signals.every((signal) => signal.aborted));
  assert.deepEqual(client.getQueryData(roomRentalKeys.detail(41)), result.from);
  assert.deepEqual(client.getQueryData(roomRentalKeys.detail(42)), result.to);
});

test('checkout checks the session again after awaiting detail cancellation', async (context) => {
  const client = cache(context);
  const cancelling = Promise.withResolvers<void>();
  const cancelled = Promise.withResolvers<void>();
  const previewKey = roomRentalKeys.checkoutPreview(41);
  client.setQueryData(previewKey, 'preview');
  context.mock.method(globalThis, 'fetch', async () => Response.json(checkedOut));
  context.mock.method(client, 'cancelQueries', () => { cancelling.resolve(); return cancelled.promise; });
  const invalidate = context.mock.method(client, 'invalidateQueries');
  const pending = commands.checkout(client);
  await cancelling.promise;
  client.setQueryData(sessionQuery.queryKey, staff(2));
  cancelled.resolve();
  await pending;
  assert.equal(client.getQueryData(roomRentalKeys.detail(41)), undefined);
  assert.equal(client.getQueryData(previewKey), 'preview');
  assert.equal(invalidate.mock.callCount(), 0);
});

test('checkout in the current session removes its preview and invalidates dependencies', async (context) => {
  const client = cache(context);
  const previewKey = roomRentalKeys.checkoutPreview(41);
  client.setQueryData(previewKey, 'preview');
  client.setQueryData(shiftKeys.closingPreview(1), 'backlog');
  client.setQueryData(orderKeys.contexts, 'contexts');
  context.mock.method(globalThis, 'fetch', async () => Response.json(checkedOut));
  const result = await commands.checkout(client);
  assert.deepEqual(client.getQueryData(roomRentalKeys.detail(41)), result);
  assert.equal(client.getQueryData(previewKey), undefined);
  assert.ok(client.getQueryState(shiftKeys.closingPreview(1))?.isInvalidated);
  assert.ok(client.getQueryState(orderKeys.contexts)?.isInvalidated);
});

test('N12 and N13: unknown outcomes request POS refreshes for the writes that affect live orders', async (context) => {
  const keys = [orderKeys.contexts, orderKeys.openAll, orderKeys.detail(3)];
  const rentalKeys = [roomBookingKeys.schedule, roomBookingKeys.bookings, roomBookingKeys.availability];
  const fetch = context.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 503 }));
  for (const [operation, submit] of Object.entries(commands)) {
    const client = cache(context);
    const detail = roomRentalKeys.detail(41);
    const moveOptions = roomRentalKeys.moveOptions(41);
    for (const key of [...keys, ...rentalKeys, detail, moveOptions]) client.setQueryData(key, 'old');
    await assert.rejects(submit(client), ApiError);
    for (const key of keys) assert.equal(client.getQueryState(key)?.isInvalidated, operation !== 'extend', operation);
    for (const key of rentalKeys) assert.ok(client.getQueryState(key)?.isInvalidated, operation);
    assert.equal(client.getQueryState(detail)?.isInvalidated, operation !== 'checkIn' && operation !== 'walkIn');
    assert.equal(client.getQueryState(moveOptions)?.isInvalidated, operation === 'move');
  }
  assert.equal(fetch.mock.callCount(), 6, 'HTTP errors must not retry');
});

test('every rental call uses the backend path, method and exact body, with the session cookie and the read signal', async (context) => {
  const calls = stub(context, ({ url, init }) => {
    if (url.endsWith('/move-options')) return { body: { rooms: [{ id: 6, code: 'P06', name: 'Phòng Mây', capacity: 8, available: true, reason: null }], currentCharge: 40_000 } };
    if (url.endsWith('/checkout-preview')) return { body: { at: '2026-12-05T04:00:00.000Z', actualMinutes: 90, billableMinutes: 90, roomCharge: 120_000, itemsAmount: 0, total: 120_000 } };
    if (url.endsWith('/move')) return { body: { from: moved, to: continued } };
    if (url.endsWith('/check-out')) return { body: checkedOut };
    if (url.endsWith('/ready')) return { body: completed };
    return { body: inUse, status: init.method === 'POST' && !url.endsWith('/extend') ? 201 : 200 };
  });
  const signal = new AbortController().signal;
  await rentals.getRoomRental(41, signal);
  await rentals.checkInRoomBooking(15, { guestCount: 3 });
  await rentals.walkInRoomRental({ roomId: 8, expectedCheckoutAt: '2026-12-05T04:00:00.000Z', contactName: 'Khách lẻ Hùng', phone: '0912345678', guestCount: 2 });
  await rentals.extendRoomRental(41, { expectedCheckoutAt: '2026-12-05T05:00:00.000Z', reason: '  Khách học thêm ' });
  await rentals.extendRoomRental(41, { expectedCheckoutAt: '2026-12-05T05:30:00.000Z', reason: '   ' });
  await rentals.getMoveOptions(41, signal);
  await rentals.moveRoomRental(41, { roomId: 6 });
  await rentals.moveRoomRental(41, { roomId: 6, reason: 'Phòng ồn' });
  await rentals.getCheckoutPreview(41, signal);
  await rentals.checkOutRoomRental(41);
  await rentals.confirmRoomReady(41);

  assert.deepEqual(calls.map((call) => [call.init.method, call.url.slice(base.length), sent(call)]), [
    ['GET', '/room-rentals/41', undefined],
    ['POST', '/bookings/15/check-in', { guestCount: 3 }],
    ['POST', '/room-rentals', { roomId: 8, expectedCheckoutAt: '2026-12-05T04:00:00.000Z', contactName: 'Khách lẻ Hùng', phone: '0912345678', guestCount: 2 }],
    ['POST', '/room-rentals/41/extend', { expectedCheckoutAt: '2026-12-05T05:00:00.000Z', reason: 'Khách học thêm' }],
    ['POST', '/room-rentals/41/extend', { expectedCheckoutAt: '2026-12-05T05:30:00.000Z' }],
    ['GET', '/room-rentals/41/move-options', undefined],
    ['POST', '/room-rentals/41/move', { roomId: 6 }],
    ['POST', '/room-rentals/41/move', { roomId: 6, reason: 'Phòng ồn' }],
    ['GET', '/room-rentals/41/checkout-preview', undefined],
    ['POST', '/room-rentals/41/check-out', undefined],
    ['POST', '/room-rentals/41/ready', undefined],
  ]);
  assert.ok(calls.every((call) => call.init.credentials === 'include'));
  for (const index of [0, 5, 8]) assert.equal(calls[index].init.signal, signal);
  // Checkout and ready send no body and no JSON content type.
  for (const index of [9, 10]) assert.equal(headerOf(calls[index], 'content-type'), null);
});

test('answers in the backend shape parse into the frontend rental', async (context) => {
  const answers = [inUse, checkedOut, completed];
  const calls = stub(context, () => ({ body: answers[calls.length - 1] }));
  const [a, b, c] = [await rentals.getRoomRental(41), await rentals.getRoomRental(41), await rentals.getRoomRental(41)];
  assert.equal(a.order, null);
  assert.deepEqual([b.status, b.order?.paymentState, b.readyBlockers], ['CHECKED_OUT', 'UNPAID', ['ORDER_UNPAID']]);
  assert.deepEqual([c.status, c.order?.paymentState], ['COMPLETED', 'PAID']);
});

test('the transfer result maps both rentals', async (context) => {
  stub(context, () => ({ body: { from: moved, to: continued } }));
  const { from, to } = await rentals.moveRoomRental(41, { roomId: 6 });
  assert.deepEqual([from.endReason, from.order?.paymentState, to.room.code, to.movedFromRentalId], ['MOVED', 'UNPAID', 'P06', 41]);
});

test('error details of the backend reach the readers; a 2xx answer that fails parsing is an unknown outcome', async (context) => {
  const answers: { body: unknown; status: number }[] = [
    { status: 409, body: { error: { code: 'MOVE_TARGET_UNAVAILABLE', message: 'Target room is unavailable.', reason: 'ROOM_NOT_READY' } } },
    { status: 409, body: { error: { code: 'ROOM_NOT_READY_TO_CONFIRM', message: 'Room is not ready.', readyBlockers: ['ORDER_UNPAID', 'ITEMS_PENDING'] } } },
    { status: 200, body: { ...checkedOut, status: 'ARCHIVED' } },
    { status: 503, body: { error: { code: 'SERVICE_UNAVAILABLE', message: 'Down.' } } },
  ];
  const calls = stub(context, () => answers[calls.length - 1]);
  const move = await rentals.moveRoomRental(41, { roomId: 6 }).catch((error: unknown) => error);
  assert.ok(move instanceof ApiError);
  assert.equal(errorMoveReason(move), 'ROOM_NOT_READY');
  assert.equal(isUnknownOutcome(move), false);
  const ready = await rentals.confirmRoomReady(41).catch((error: unknown) => error);
  assert.deepEqual(errorReadyBlockers(ready), ['ORDER_UNPAID', 'ITEMS_PENDING']);
  const drift = await rentals.checkOutRoomRental(41).catch((error: unknown) => error);
  assert.ok(!(drift instanceof ApiError));
  assert.equal(isUnknownOutcome(drift), true);
  const down = await rentals.checkOutRoomRental(41).catch((error: unknown) => error);
  assert.equal(isUnknownOutcome(down), true);
});
