import { keepPreviousData, queryOptions, type QueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { orderKeys, preparationKeys } from '../../orders/index.ts';
import { paymentKeys, sessionScopedMutation } from '../../payments/index.ts';
import { roomRentalKeys } from '../../room-bookings/index.ts';
// The shift feature's public index also exports components; its keys module is the node-safe part.
import { shiftKeys } from '../../shifts/api/shifts.queries.ts';
import type {
  CreateRefundInput, DecideRefundInput, ExecuteRefundInput, RefundListCriteria, RefundRequest, RefundResultInput, UnresolvedCriteria,
} from '../schemas/refund.schema.ts';
import { RefundError } from './refund-error.ts';
import {
  approveRefund, createRefund, executeRefund, getRefundRequest, getRefundRequests, getRefundSources, getUnresolvedCollections, recordRefundResult,
  rejectRefund, withdrawRefund,
} from './refunds.api.ts';

type Generation = string | undefined;
const all = ['private', 'refunds'] as const;

/** `allowedActions` depend on the signed-in person, so every entry carries the session generation. */
export const refundKeys = {
  all,
  list: (generation: Generation, scope: RefundListCriteria['scope'], criteria: RefundListCriteria) => [...all, generation, 'list', scope, criteria] as const,
  detail: (generation: Generation, id: number) => [...all, generation, 'detail', id] as const,
  sources: (generation: Generation, orderId: number) => [...all, generation, 'sources', orderId] as const,
  unresolved: (generation: Generation, criteria: UnresolvedCriteria) => [...all, generation, 'unresolved', criteria] as const,
};

/** The generation of the signed-in session; undefined while signed out. */
export function refundGeneration(client: QueryClient): Generation {
  return client.getQueryData(sessionQuery.queryKey)?.sessionGeneration;
}

/** AD05 and the sales list: other people decide and execute, so the list follows the server; the page stays while the next loads. */
export function refundListQueryOptions(generation: Generation, criteria: RefundListCriteria) {
  return queryOptions({
    queryKey: refundKeys.list(generation, criteria.scope, criteria),
    queryFn: ({ signal }) => getRefundRequests(criteria, signal),
    enabled: generation !== undefined,
    staleTime: 5_000,
    refetchInterval: 15_000,
    placeholderData: keepPreviousData,
  });
}

export function refundRequestQueryOptions(generation: Generation, id: number) {
  return queryOptions({ queryKey: refundKeys.detail(generation, id), queryFn: ({ signal }) => getRefundRequest(id, signal), enabled: generation !== undefined, staleTime: 0 });
}

/** Loaded when BH07 opens: the refundable amounts must be current (F2). */
export function refundSourcesQueryOptions(generation: Generation, orderId: number) {
  return queryOptions({ queryKey: refundKeys.sources(generation, orderId), queryFn: ({ signal }) => getRefundSources(orderId, signal), enabled: generation !== undefined, staleTime: 0 });
}

export function unresolvedCollectionsQueryOptions(generation: Generation, criteria: UnresolvedCriteria) {
  return queryOptions({
    queryKey: refundKeys.unresolved(generation, criteria),
    queryFn: ({ signal }) => getUnresolvedCollections(criteria, signal),
    enabled: generation !== undefined,
    staleTime: 5_000,
    placeholderData: keepPreviousData,
  });
}

const knownErrorCodes = new Set([
  'VALIDATION_ERROR', 'FORBIDDEN', 'SELF_APPROVAL_NOT_ALLOWED', 'REFUND_REQUEST_NOT_FOUND', 'PAYMENT_NOT_FOUND', 'ORDER_NOT_FOUND', 'ORDER_ITEM_NOT_FOUND',
  'REFUND_NOT_ALLOWED', 'REFUND_AMOUNT_EXCEEDED', 'REFUND_ITEMS_UNAVAILABLE', 'REFUND_STATE_CHANGED', 'REFUND_IN_PROGRESS', 'REFUND_ALREADY_COMPLETED',
  'BANK_REFERENCE_USED', 'INSUFFICIENT_DRAWER_CASH', 'SHIFT_NOT_OPEN',
]);

/** Every error code that has its own message (the i18n test checks both languages). */
export const refundErrorCodes: readonly string[] = [...knownErrorCodes];

/** Key in the `refunds` namespace for a refund error; unknown codes get the generic text. */
export function refundErrorKey(error: unknown): string {
  return error instanceof ApiError && knownErrorCodes.has(error.code) ? `apiErrors.${error.code}` : 'apiErrors.generic';
}

/** Data that an error code says is out of date, refetched before the next try. */
export function refundStaleData(code: string | null): Array<'sources' | 'summary' | 'request' | 'shift'> {
  switch (code) {
    case 'REFUND_AMOUNT_EXCEEDED':
    case 'REFUND_ITEMS_UNAVAILABLE':
    case 'REFUND_NOT_ALLOWED': return ['sources', 'summary'];
    case 'REFUND_STATE_CHANGED':
    case 'REFUND_IN_PROGRESS':
    case 'REFUND_ALREADY_COMPLETED':
    case 'SELF_APPROVAL_NOT_ALLOWED':
    case 'REFUND_REQUEST_NOT_FOUND': return ['request'];
    case 'SHIFT_NOT_OPEN':
    case 'INSUFFICIENT_DRAWER_CASH': return ['shift'];
    default: return [];
  }
}

type Reach = 'decision' | 'units';

/**
 * Writes the returned request and refreshes what it makes stale (not awaited). A decision changes
 * the request, its hold in BH05's summary and the backlog; anything that may release or refund units
 * or money also touches orders, the preparation queue (F19), rentals and the drawer.
 */
function refreshAfterRefund(client: QueryClient, request: RefundRequest, reach: Reach) {
  client.setQueryData(refundKeys.detail(refundGeneration(client), request.id), request);
  void client.invalidateQueries({ queryKey: refundKeys.all });
  void client.invalidateQueries({ queryKey: paymentKeys.all });
  void client.invalidateQueries({ queryKey: shiftKeys.all });
  if (reach === 'decision') return;
  void client.invalidateQueries({ queryKey: orderKeys.all });
  void client.invalidateQueries({ queryKey: preparationKeys.all });
  void client.invalidateQueries({ queryKey: roomRentalKeys.all });
}

/** The request as the server sees it goes to the screen; other refusals refetch what they name. */
function refreshAfterError(client: QueryClient, error: unknown, context: { id?: number; orderId?: number }) {
  if (!(error instanceof ApiError)) return;
  if (error instanceof RefundError && error.request) client.setQueryData(refundKeys.detail(refundGeneration(client), error.request.id), error.request);
  for (const stale of refundStaleData(error.code)) {
    if (stale === 'request') void client.invalidateQueries({ queryKey: refundKeys.all });
    if (stale === 'sources' && context.orderId !== undefined) void client.invalidateQueries({ queryKey: refundKeys.sources(refundGeneration(client), context.orderId) });
    if (stale === 'summary' && context.orderId !== undefined) void client.invalidateQueries({ queryKey: paymentKeys.summary(context.orderId) });
    if (stale === 'shift') {
      void client.invalidateQueries({ queryKey: shiftKeys.all });
      void client.invalidateQueries({ queryKey: orderKeys.shift });
    }
  }
}

/** `orderId` is the order whose sources and summary a refusal makes stale; null for a collection without an order. */
export type CreateRefundVariables = CreateRefundInput & { orderId: number | null };
export type DecideRefundVariables = DecideRefundInput & { id: number };
export type ExecuteRefundVariables = ExecuteRefundInput & { id: number };
export type RefundResultVariables = RefundResultInput & { id: number };

/** POST /refund-requests. No optimistic update and no automatic retry; the caller keeps one request id per action. */
export function createRefundMutation(client: QueryClient) {
  return sessionScopedMutation(client, {
    mutationFn: ({ target, amount, items, reason, requestId }: CreateRefundVariables) => createRefund({ target, amount, items, reason, requestId }),
    onSuccess: (request) => refreshAfterRefund(client, request, 'units'),
    onError: (error, { orderId }) => refreshAfterError(client, error, { orderId: orderId ?? undefined }),
  });
}

function decisionMutation(client: QueryClient, send: (id: number, body: DecideRefundInput) => Promise<RefundRequest>, reach: Reach) {
  return sessionScopedMutation(client, {
    mutationFn: ({ id, ...body }: DecideRefundVariables) => send(id, body),
    onSuccess: (request) => refreshAfterRefund(client, request, reach),
    onError: (error, { id }) => refreshAfterError(client, error, { id }),
  });
}

/** POST /refund-requests/:id/approve: the hold stays, so units and orders do not change. */
export const approveRefundMutation = (client: QueryClient) => decisionMutation(client, (id, body) => approveRefund(id, body), 'decision');
/** POST /refund-requests/:id/reject: releases the hold and the held units. */
export const rejectRefundMutation = (client: QueryClient) => decisionMutation(client, (id, body) => rejectRefund(id, body), 'units');
/** POST /refund-requests/:id/withdraw: releases the hold and the held units. */
export const withdrawRefundMutation = (client: QueryClient) => decisionMutation(client, (id, body) => withdrawRefund(id, body), 'units');

/** POST /refund-requests/:id/execute */
export function executeRefundMutation(client: QueryClient) {
  return sessionScopedMutation(client, {
    mutationFn: ({ id, ...body }: ExecuteRefundVariables) => executeRefund(id, body),
    onSuccess: (request) => refreshAfterRefund(client, request, 'units'),
    onError: (error, { id }) => refreshAfterError(client, error, { id }),
  });
}

/** POST /refund-requests/:id/result */
export function recordRefundResultMutation(client: QueryClient) {
  return sessionScopedMutation(client, {
    mutationFn: ({ id, ...body }: RefundResultVariables) => recordRefundResult(id, body as RefundResultInput),
    onSuccess: (request) => refreshAfterRefund(client, request, 'units'),
    onError: (error, { id }) => refreshAfterError(client, error, { id }),
  });
}
