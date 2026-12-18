import assert from 'node:assert/strict';
import test from 'node:test';
import { MutationObserver, QueryClient, type MutationOptions } from '@tanstack/react-query';

process.env.TZ = 'America/Los_Angeles';

const { resetFixtureBackend } = await import('../src/features/room-bookings/api/fixture-backend.ts');
const { sessionQuery } = await import('../src/features/auth/api/auth.api.ts');
const api = await import('../src/features/refunds/api/refunds.api.ts');
const queries = await import('../src/features/refunds/api/refunds.queries.ts');
const { RefundError } = await import('../src/features/refunds/api/refund-error.ts');
const { refundRequestSchema, refundSourcesSchema } = await import('../src/features/refunds/schemas/refund.schema.ts');
const { orderKeys, preparationKeys } = await import('../src/features/orders/index.ts');
const { paymentKeys } = await import('../src/features/payments/index.ts');
const { roomRentalKeys } = await import('../src/features/room-bookings/index.ts');
const { shiftKeys } = await import('../src/features/shifts/api/shifts.queries.ts');
const { toInstant, parseTime } = await import('../src/features/room-bookings/room-schedule.ts');
const { ApiError } = await import('../src/shared/api/api-error.ts');

// BL-062 refund API functions, keys and mutations (docs/refunds-and-shifts.md, "Query keys, hooks
// and invalidation"). The fixture answers; the seeded requests come from employees 2 and 3.

const now = () => new Date(toInstant('2026-12-16', parseTime('10:10')));
const account = () => ({ id: 9, name: 'Ngô Hà' });
const listCriteria = { scope: 'approve' as const, status: 'ALL' as const, search: '', page: 1, pageSize: 20 };

function signedIn(generation = 'first') {
  const client = new QueryClient();
  const identity = { id: 9, fullName: 'Ngô Hà', roles: [], permissions: ['sales.manage', 'refunds.approve'], sessionGeneration: generation };
  client.setQueryData<typeof identity>(sessionQuery.queryKey, identity);
  return client;
}
const run = <TData, TVariables>(client: QueryClient, options: object, variables: TVariables) =>
  new MutationObserver<TData, unknown, TVariables>(client, options as MutationOptions<TData, unknown, TVariables>).mutate(variables);
/** A seeded request waiting for approval, from someone other than the signed-in account. */
const pendingRequest = async () => (await api.getRefundRequests({ ...listCriteria, status: 'PENDING_APPROVAL' })).items.find((item) => item.requestedBy.id !== account().id)!;

test('every refund endpoint resolves to parsed data through the shared fixture', async () => {
  resetFixtureBackend(now, account);
  const page = await api.getRefundRequests(listCriteria);
  assert.equal(page.items.length, 5);
  const request = await api.getRefundRequest(page.items[0].id);
  assert.ok(refundRequestSchema.safeParse(request).success);
  const sources = await api.getRefundSources(request.order!.id);
  assert.ok(sources.sources.length > 0);
  const unresolved = await api.getUnresolvedCollections({ page: 1, pageSize: 20 });
  assert.ok(unresolved.items.length > 0);
  const source = sources.sources.find((item) => item.refundable > 0)!;
  const created = await api.createRefund({ target: { kind: 'ALLOCATION', allocationId: source.allocationId }, amount: 1_000, items: [], reason: 'Khách phàn nàn', requestId: 'create' });
  assert.equal(created.status, 'PENDING_APPROVAL');
  const pending = await pendingRequest();
  const approved = await api.approveRefund(pending.id, { basis: 'Đúng quy định', requestId: 'approve' });
  assert.equal(approved.status, 'APPROVED');
  const executed = await api.executeRefund(approved.id, { method: 'BANK_TRANSFER', requestId: 'execute' });
  assert.equal(executed.processing, true);
  assert.equal((await api.recordRefundResult(approved.id, { outcome: 'REFUSED', requestId: 'result' })).status, 'FAILED');
  assert.equal((await api.withdrawRefund(approved.id, { basis: 'Khách không nhận', requestId: 'withdraw' })).status, 'REJECTED');
  const toReject = await api.createRefund({ target: { kind: 'ALLOCATION', allocationId: source.allocationId }, amount: 1_000, items: [], reason: 'x', requestId: 'create-2' });
  await assert.rejects(api.rejectRefund(toReject.id, { basis: 'Tự từ chối', requestId: 'reject' }), { code: 'SELF_APPROVAL_NOT_ALLOWED' });
});

test('every refund function honours an aborted signal', async () => {
  resetFixtureBackend(now, account);
  const controller = new AbortController();
  controller.abort();
  const aborted = { name: 'AbortError' };
  const decision = { basis: 'x', requestId: 'r' };
  await assert.rejects(api.getRefundRequests(listCriteria, controller.signal), aborted);
  await assert.rejects(api.getRefundRequest(1, controller.signal), aborted);
  await assert.rejects(api.getRefundSources(1, controller.signal), aborted);
  await assert.rejects(api.getUnresolvedCollections({ page: 1, pageSize: 20 }, controller.signal), aborted);
  await assert.rejects(api.createRefund({ target: { kind: 'COLLECTION', paymentId: 1 }, amount: 1, items: [], reason: 'x', requestId: 'c' }, controller.signal), aborted);
  await assert.rejects(api.approveRefund(1, decision, controller.signal), aborted);
  await assert.rejects(api.rejectRefund(1, decision, controller.signal), aborted);
  await assert.rejects(api.withdrawRefund(1, decision, controller.signal), aborted);
  await assert.rejects(api.executeRefund(1, { method: 'CASH', requestId: 'e' }, controller.signal), aborted);
  await assert.rejects(api.recordRefundResult(1, { outcome: 'UNKNOWN', requestId: 'u' }, controller.signal), aborted);
});

test('a contract drift fails at the boundary', async () => {
  resetFixtureBackend(now, account);
  const request = (await api.getRefundRequests(listCriteria)).items[0];
  assert.equal(refundRequestSchema.safeParse({ ...request, status: 'CANCELLED' }).success, false);
  assert.equal(refundRequestSchema.safeParse({ ...request, amount: 0 }).success, false);
  assert.equal(refundRequestSchema.safeParse({ ...request, allowedActions: ['PAY'] }).success, false);
  const sources = await api.getRefundSources(request.order!.id);
  const [source] = sources.sources;
  assert.equal(refundSourcesSchema.safeParse({ ...sources, sources: [{ ...source, refundable: source.refundable + 1 }] }).success, false);
});

test('refund keys are private, carry the session generation and every input', () => {
  const { refundKeys } = queries;
  assert.deepEqual(refundKeys.all, ['private', 'refunds']);
  assert.deepEqual(refundKeys.list('g1', 'sales', listCriteria), ['private', 'refunds', 'g1', 'list', 'sales', listCriteria]);
  assert.deepEqual(refundKeys.detail('g1', 4), ['private', 'refunds', 'g1', 'detail', 4]);
  assert.deepEqual(refundKeys.sources('g1', 7), ['private', 'refunds', 'g1', 'sources', 7]);
  assert.deepEqual(refundKeys.unresolved('g1', { page: 2, pageSize: 20 }), ['private', 'refunds', 'g1', 'unresolved', { page: 2, pageSize: 20 }]);
  const list = queries.refundListQueryOptions('g1', listCriteria);
  assert.deepEqual([list.staleTime, list.refetchInterval, typeof list.placeholderData], [5_000, 15_000, 'function']);
  assert.equal(queries.refundRequestQueryOptions('g1', 4).staleTime, 0);
  assert.equal(queries.refundSourcesQueryOptions('g1', 7).staleTime, 0);
  assert.equal(queries.unresolvedCollectionsQueryOptions('g1', { page: 1, pageSize: 20 }).staleTime, 5_000);
  assert.equal(queries.refundListQueryOptions(undefined, listCriteria).enabled, false);
});

test('refund error codes have their own text key; anything else is generic', () => {
  assert.equal(queries.refundErrorKey(new RefundError(409, 'REFUND_AMOUNT_EXCEEDED', { refundable: 0 })), 'apiErrors.REFUND_AMOUNT_EXCEEDED');
  assert.equal(queries.refundErrorKey(new ApiError(500, 'BOOM')), 'apiErrors.generic');
  assert.equal(queries.refundErrorKey(new Error('network')), 'apiErrors.generic');
  for (const code of ['SELF_APPROVAL_NOT_ALLOWED', 'REFUND_STATE_CHANGED', 'INSUFFICIENT_DRAWER_CASH', 'BANK_REFERENCE_USED', 'SHIFT_NOT_OPEN', 'VALIDATION_ERROR']) {
    assert.ok(queries.refundErrorCodes.includes(code), code);
  }
  assert.deepEqual(queries.refundStaleData('REFUND_ITEMS_UNAVAILABLE'), ['sources', 'summary']);
  assert.deepEqual(queries.refundStaleData('REFUND_STATE_CHANGED'), ['request']);
  assert.deepEqual(queries.refundStaleData('SHIFT_NOT_OPEN'), ['shift']);
  assert.deepEqual(queries.refundStaleData('INSUFFICIENT_DRAWER_CASH'), ['shift']);
  assert.deepEqual(queries.refundStaleData('BOOM'), []);
});

test('a request writes its detail and refreshes refunds, orders, payments, the queue, rentals and the drawer, without retry', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  const keys = [queries.refundKeys.all, orderKeys.all, paymentKeys.all, preparationKeys.all, roomRentalKeys.all, shiftKeys.all];
  const fill = () => { for (const key of keys) client.setQueryData([...key, 'x'], {}); };
  const stale = () => keys.map((key) => client.getQueryState([...key, 'x'])?.isInvalidated ?? false);
  const request = (await api.getRefundRequests(listCriteria)).items[0];
  const source = (await api.getRefundSources(request.order!.id)).sources.find((item) => item.refundable > 0)!;
  fill();
  const mutation = queries.createRefundMutation(client);
  assert.equal(mutation.retry, undefined);
  const created = await run(client, mutation, { orderId: request.order!.id, target: { kind: 'ALLOCATION', allocationId: source.allocationId }, amount: 1_000, items: [], reason: 'x', requestId: 'create' });
  assert.deepEqual(stale(), [true, true, true, true, true, true]);
  assert.deepEqual(client.getQueryData(queries.refundKeys.detail('first', (created as { id: number }).id)), created);
  // Approval moves no money and no unit: refunds, payments and the drawer only.
  fill();
  const pending = await pendingRequest();
  await run(client, queries.approveRefundMutation(client), { id: pending.id, basis: 'ok', requestId: 'approve' });
  assert.deepEqual(stale(), [true, false, true, false, false, true]);
  for (const build of [queries.rejectRefundMutation, queries.withdrawRefundMutation, queries.executeRefundMutation, queries.recordRefundResultMutation]) {
    assert.equal(build(client).retry, undefined);
  }
});

test('a refusal that carries the request writes it; a stale source refetches sources and the summary', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  const pending = await pendingRequest();
  await api.approveRefund(pending.id, { basis: 'ok', requestId: 'first-approve' });
  await assert.rejects(run(client, queries.approveRefundMutation(client), { id: pending.id, basis: 'again', requestId: 'second-approve' }), { code: 'REFUND_STATE_CHANGED' });
  assert.equal((client.getQueryData(queries.refundKeys.detail('first', pending.id)) as { status: string }).status, 'APPROVED');
  const orderId = pending.order!.id;
  const source = (await api.getRefundSources(orderId)).sources.find((item) => item.refundable > 0)!;
  client.setQueryData(queries.refundKeys.sources('first', orderId), {});
  client.setQueryData(paymentKeys.summary(orderId), {});
  await assert.rejects(run(client, queries.createRefundMutation(client), {
    orderId, target: { kind: 'ALLOCATION', allocationId: source.allocationId }, amount: source.refundable + 1, items: [], reason: 'x', requestId: 'too-much',
  }), { code: 'REFUND_AMOUNT_EXCEEDED', refundable: source.refundable });
  assert.equal(client.getQueryState(queries.refundKeys.sources('first', orderId))?.isInvalidated, true);
  assert.equal(client.getQueryState(paymentKeys.summary(orderId))?.isInvalidated, true);
});

test('an answer that arrives after logout writes nothing to the cache', async () => {
  resetFixtureBackend(now, account);
  const client = signedIn();
  const pending = await pendingRequest();
  const answer = run(client, queries.approveRefundMutation(client), { id: pending.id, basis: 'ok', requestId: 'late' });
  client.setQueryData(sessionQuery.queryKey, null);
  await answer;
  assert.equal(client.getQueryData(queries.refundKeys.detail('first', pending.id)), undefined);
});
