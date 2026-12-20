import assert from 'node:assert/strict';
import test from 'node:test';
import { environmentManager, MutationObserver, QueryClient, QueryObserver, type MutationOptions } from '@tanstack/react-query';

process.env.TZ = 'America/Los_Angeles';

const { resetFixtureBackend } = await import('../src/features/room-bookings/api/fixture-backend.ts');
const { getQueryClient } = await import('../src/shared/providers/query-client.ts');
const { sessionQuery } = await import('../src/features/auth/api/auth.api.ts');
const api = await import('../src/features/shifts/api/shifts.api.ts');
const queries = await import('../src/features/shifts/api/shifts.queries.ts');
const { closeState, expectedCashChange } = await import('../src/features/shifts/shift-view.ts');
const { getPaymentSummary, payCash } = await import('../src/features/payments/api/payments.api.ts');
const { ShiftError } = await import('../src/features/shifts/api/shift-error.ts');
const { closingPreviewSchema } = await import('../src/features/shifts/schemas/shift.schema.ts');
const { fixtureShiftStorageKey, readFixtureCloseFailure } = await import('../src/features/shifts/fixture.ts');
const { currentShiftQueryOptions, orderKeys } = await import('../src/features/orders/index.ts');
const { paymentKeys } = await import('../src/features/payments/index.ts');
const { toInstant, parseTime } = await import('../src/features/room-bookings/room-schedule.ts');
const { ApiError } = await import('../src/shared/api/api-error.ts');

const now = () => new Date(toInstant('2026-12-16', parseTime('10:10')));
const account = () => ({ id: 9, name: 'Ngô Hà' });

async function closeInput(requestId: string) {
  const { cash, backlog } = await api.getClosingPreview();
  return { countedCash: cash.expected, explanation: null, expectedCash: cash.expected, backlogKeys: backlog.map((entry) => entry.key), requestId };
}

function signedIn() {
  const client = new QueryClient();
  const identity = { id: 9, fullName: 'Ngô Hà', roles: [], permissions: ['sales.manage'], sessionGeneration: 'first' };
  client.setQueryData<typeof identity>(sessionQuery.queryKey, identity);
  return client;
}
const run = <TData, TVariables>(client: QueryClient, options: object, variables: TVariables) =>
  new MutationObserver<TData, unknown, TVariables>(client, options as MutationOptions<TData, unknown, TVariables>).mutate(variables);

test('every shift endpoint resolves to parsed data through the shared fixture', async () => {
  resetFixtureBackend(now, account);
  const preview = await api.getClosingPreview();
  assert.equal(preview.shift.id, 2);
  // The seed: opening cash from shift 1, the cash of the paid orders and the 4a collection on B08.
  assert.equal(preview.cash.opening, 500_000);
  assert.ok(preview.cash.cashInReconciliation > 0 && preview.cash.cashCollected > preview.cash.cashInReconciliation);
  assert.deepEqual([...new Set(preview.backlog.map((entry) => entry.kind))], ['ORDER', 'RENTAL', 'PAYMENT', 'REFUND']);
  const closed = await api.closeShift(2, await closeInput('close'));
  assert.deepEqual((await api.getLatestClosedShift()).shift, closed);
  assert.equal((await api.getOpeningPreview()).handoverCash, closed.countedCash);
  const opened = await api.openShift({ previousShiftId: 2, topUp: 100_000, requestId: 'open' });
  assert.deepEqual([opened.shift?.id, opened.shift?.employeeName, opened.shift?.openingCash], [3, 'Ngô Hà', closed.countedCash + 100_000]);
});

test('every shift function honours an aborted signal', async () => {
  resetFixtureBackend(now, account);
  const controller = new AbortController();
  controller.abort();
  const aborted = { name: 'AbortError' };
  await assert.rejects(api.getOpeningPreview(controller.signal), aborted);
  await assert.rejects(api.getClosingPreview(controller.signal), aborted);
  await assert.rejects(api.getLatestClosedShift(controller.signal), aborted);
  await assert.rejects(api.openShift({ previousShiftId: 2, topUp: 0, requestId: 'a' }, controller.signal), aborted);
  await assert.rejects(api.closeShift(2, { countedCash: 0, explanation: null, expectedCash: 0, backlogKeys: [], requestId: 'b' }, controller.signal), aborted);
});

test('a contract drift fails at the boundary', async () => {
  resetFixtureBackend(now, account);
  const preview = await api.getClosingPreview();
  assert.equal(closingPreviewSchema.safeParse({ ...preview, cash: { ...preview.cash, expected: -1 } }).success, false);
  assert.equal(closingPreviewSchema.safeParse({ ...preview, cash: { ...preview.cash, expected: undefined } }).success, false);
  assert.equal(closingPreviewSchema.safeParse({ ...preview, backlog: [{ ...preview.backlog[0], kind: 'BOOKING' }] }).success, false);
});

test('shift keys are private, include their input and share the prefix of the current shift', () => {
  const { shiftKeys } = queries;
  assert.deepEqual(shiftKeys.closingPreview(2), ['private', 'cashier-shifts', 'closing-preview', 2]);
  for (const key of [orderKeys.shift, shiftKeys.openingPreview, shiftKeys.latestClosed, shiftKeys.closingPreview(2)]) {
    assert.deepEqual(key.slice(0, 2), [...shiftKeys.all]);
  }
  assert.deepEqual(currentShiftQueryOptions().queryKey, orderKeys.shift);
  assert.deepEqual([queries.openingPreviewQueryOptions().staleTime, queries.closingPreviewQueryOptions(2).staleTime], [0, 0]);
  assert.equal(queries.closingPreviewQueryOptions(2).refetchInterval, 15_000);
});

test('shift error codes have their own text; anything else is generic', () => {
  assert.equal(queries.shiftErrorKey(new ShiftError(409, 'SHIFT_TOTALS_CHANGED')), 'apiErrors.SHIFT_TOTALS_CHANGED');
  assert.equal(queries.shiftErrorKey(new ApiError(500, 'BOOM')), 'apiErrors.generic');
  assert.equal(queries.shiftErrorKey(new Error('network')), 'apiErrors.generic');
});

test('opening and closing refresh every shift entry and the payment summaries, without retry', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  const stale = () => [orderKeys.shift, queries.shiftKeys.latestClosed, paymentKeys.summary(1)].map((key) => client.getQueryState(key)?.isInvalidated);
  const fill = () => { for (const key of [orderKeys.shift, queries.shiftKeys.latestClosed, paymentKeys.summary(1)]) client.setQueryData(key, {}); };
  fill();
  assert.equal(queries.closeShiftMutation(client).retry, undefined);
  await run(client, queries.closeShiftMutation(client), { shiftId: 2, ...(await closeInput('close')) });
  assert.deepEqual(stale(), [true, true, true]);
  fill();
  await run(client, queries.openShiftMutation(client), { previousShiftId: 2, topUp: 0, requestId: 'open' });
  assert.deepEqual(stale(), [true, true, true]);
});

test('a refused close puts the server\'s new values in the form\'s preview', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  const input = await closeInput('close');
  await assert.rejects(run(client, queries.closeShiftMutation(client), { shiftId: 2, ...input, expectedCash: 1 }), { code: 'SHIFT_TOTALS_CHANGED' });
  assert.deepEqual(client.getQueryData(queries.shiftKeys.closingPreview(2)), await api.getClosingPreview());
});

test('S10 the form\'s own 15 s refetch shows new totals but does not confirm them', async (t) => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  environmentManager.setIsServer(() => false); // an observer refetches on a timer only in a browser
  t.after(() => environmentManager.setIsServer(() => true));
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const elapse = async (ms: number) => { t.mock.timers.tick(ms); await new Promise(setImmediate); };
  const request = async <T>(pending: Promise<T>) => { await elapse(300); return pending; };
  const form = new QueryObserver(client, queries.closingPreviewQueryOptions(2));
  const unsubscribe = form.subscribe(() => {});
  t.after(unsubscribe);
  await elapse(300);
  const loaded = form.getCurrentResult().data!;
  const confirmed = loaded.cash.expected;

  // Someone else collects cash while the drawer is counted; nothing is submitted here.
  const { amounts } = await request(getPaymentSummary(4));
  await request(payCash(4, { expectedAmount: amounts.due, cashReceived: amounts.due, requestId: 'other-person' }));
  assert.equal(form.getCurrentResult().data!.cash.expected, confirmed);
  await elapse(15_000);
  await elapse(300);
  const { cash, backlog } = form.getCurrentResult().data!;
  assert.equal(cash.expected, confirmed + amounts.due);

  const backlogKeys = backlog.map((entry) => entry.key);
  const counted = { counted: confirmed, invalid: false, backlogKeys, confirmedKeys: backlogKeys, running: false };
  const cashChange = expectedCashChange(confirmed, cash.expected);
  assert.deepEqual(cashChange, { from: confirmed, to: confirmed + amounts.due });
  assert.deepEqual(closeState({ ...counted, cashChange }), { disabled: true, reasonKey: 'close.confirmTotals' });
  // The confirmed amount is what is sent, so the server refuses as well.
  const input = { countedCash: confirmed, explanation: null, backlogKeys };
  const refused = assert.rejects(api.closeShift(2, { ...input, expectedCash: confirmed, requestId: 'old' }), { code: 'SHIFT_TOTALS_CHANGED' });
  await elapse(300);
  await refused;
  const closed = await request(api.closeShift(2, { ...input, explanation: 'Thiếu khoản vừa thu', expectedCash: cash.expected, requestId: 'new' }));
  assert.equal(closed.difference, -amounts.due);
});

test('someone else opened first: every shift entry is refreshed', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  client.setQueryData(orderKeys.shift, { shift: null });
  await assert.rejects(run(client, queries.openShiftMutation(client), { previousShiftId: 2, topUp: 0, requestId: 'late' }), { code: 'SHIFT_ALREADY_OPEN' });
  assert.equal(client.getQueryState(orderKeys.shift)?.isInvalidated, true);
  assert.equal(client.getQueryData(currentShiftQueryOptions().queryKey)?.shift?.id, 2); // the open shift comes with the error
});

test('the answer itself moves the page: no stale form or dialog is shown until the refetch', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  const closed = await run(client, queries.closeShiftMutation(client), { shiftId: 2, ...(await closeInput('close')) });
  assert.deepEqual(client.getQueryData(orderKeys.shift), { shift: null });
  assert.deepEqual(client.getQueryData(queries.shiftKeys.latestClosed), { shift: closed });
  const opened = await run(client, queries.openShiftMutation(client), { previousShiftId: 2, topUp: 0, requestId: 'open' });
  assert.deepEqual(client.getQueryData(orderKeys.shift), opened);
});

test('S4 a changed handover puts the new one in the dialog', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  await api.closeShift(2, await closeInput('close'));
  await assert.rejects(run(client, queries.openShiftMutation(client), { previousShiftId: 1, topUp: 0, requestId: 'old' }), { code: 'SHIFT_HANDOVER_CHANGED' });
  assert.deepEqual(client.getQueryData(queries.shiftKeys.openingPreview), await api.getOpeningPreview());
});

test('an answer that arrives after logout writes nothing to the cache', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  const input = await closeInput('close');
  const pending = run(client, queries.closeShiftMutation(client), { shiftId: 2, ...input, expectedCash: 1 });
  client.setQueryData(sessionQuery.queryKey, null);
  await assert.rejects(pending, { code: 'SHIFT_TOTALS_CHANGED' });
  assert.equal(client.getQueryData(queries.shiftKeys.closingPreview(2)), undefined);
});

test('S1 the shift names the account that sent the request, also when the session changes before it is processed', async (t) => {
  // The fixture reads the browser's one query client, which exists only with a window.
  const browser = globalThis as { window?: unknown };
  browser.window = { sessionStorage: { getItem: () => null, removeItem: () => {} } };
  t.after(() => { getQueryClient().clear(); delete browser.window; });
  const signIn = (id: number, fullName: string) => getQueryClient().setQueryData<object>(sessionQuery.queryKey, { id, fullName, roles: [], permissions: ['sales.manage'] });

  for (const change of [() => getQueryClient().setQueryData(sessionQuery.queryKey, null), () => signIn(8, 'Lý An')]) {
    resetFixtureBackend(now);
    signIn(7, 'Trần Hà');
    await api.closeShift(2, await closeInput('close'));
    const pending = api.openShift({ previousShiftId: 2, topUp: 0, requestId: 'open' });
    change();
    assert.equal((await pending).shift?.employeeName, 'Trần Hà');
  }
  // The account belongs to that request only.
  await api.closeShift(3, await closeInput('close-3'));
  assert.equal((await api.openShift({ previousShiftId: 3, topUp: 0, requestId: 'open-4' })).shift?.employeeName, 'Lý An');
});

test('S11 demo flag "fail-close" is read once and then cleared; storage errors leave it off', () => {
  const items = new Map([[fixtureShiftStorageKey, 'fail-close']]);
  const storage = () => ({ getItem: (key: string) => items.get(key) ?? null, removeItem: (key: string) => { items.delete(key); } });
  assert.deepEqual([readFixtureCloseFailure(storage), readFixtureCloseFailure(storage)], [true, false]);
  items.set(fixtureShiftStorageKey, 'closed');
  assert.deepEqual([readFixtureCloseFailure(storage), items.size], [false, 1]);
  assert.equal(readFixtureCloseFailure(() => undefined), false);
  assert.equal(readFixtureCloseFailure(() => { throw new Error('blocked'); }), false);
});
