import { queryOptions } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import type { OrderContext } from '../schemas/order.schema.ts';
import { getCurrentShift, getOpenOrder, getOrder, getPosMenu, getServiceContexts } from './orders.api.ts';

/** The context's own id: the table, the rental, or nothing for takeaway. */
const contextId = (context: OrderContext) => (context.serviceType === 'DINE_IN' ? context.tableId : context.serviceType === 'STUDY_ROOM' ? context.rentalId : null);

export const orderKeys = {
  all: ['private', 'orders'] as const,
  menu: ['private', 'orders', 'pos-menu'] as const,
  contexts: ['private', 'orders', 'service-contexts'] as const,
  detail: (id: number) => ['private', 'orders', 'detail', id] as const,
  openAll: ['private', 'orders', 'open'] as const,
  open: (context: OrderContext) => ['private', 'orders', 'open', context.serviceType, contextId(context)] as const,
  shift: ['private', 'cashier-shifts', 'current'] as const,
};

/** The cart shows preparation progress, so an order is refreshed while the POS shows it. */
export const orderRefreshMs = 15_000;

export function currentShiftQueryOptions() {
  return queryOptions({ queryKey: orderKeys.shift, queryFn: ({ signal }) => getCurrentShift(signal), staleTime: 30_000, refetchInterval: 60_000 });
}

/** The catalog changes rarely during a shift; an unavailable item is also caught on confirmation. */
export function posMenuQueryOptions() {
  return queryOptions({ queryKey: orderKeys.menu, queryFn: ({ signal }) => getPosMenu(signal), staleTime: 60_000 });
}

/** Tables and rentals in use change often: always fetched fresh when the context dialog opens. */
export function serviceContextsQueryOptions() {
  return queryOptions({ queryKey: orderKeys.contexts, queryFn: ({ signal }) => getServiceContexts(signal), staleTime: 0 });
}

export function orderQueryOptions(id: number) {
  return queryOptions({ queryKey: orderKeys.detail(id), queryFn: ({ signal }) => getOrder(id, signal), staleTime: 5_000, retry: false, refetchInterval: orderRefreshMs });
}

export function openOrderQueryOptions(context: OrderContext) {
  return queryOptions({ queryKey: orderKeys.open(context), queryFn: ({ signal }) => getOpenOrder(context, signal), staleTime: 5_000, retry: false, refetchInterval: orderRefreshMs });
}

const knownErrorCodes = new Set([
  'SHIFT_NOT_OPEN', 'TABLE_UNAVAILABLE', 'RENTAL_NOT_IN_USE', 'MENU_ITEM_UNAVAILABLE', 'ORDER_NOT_FOUND', 'ORDER_ITEM_NOT_FOUND',
  'ORDER_ALREADY_PAID', 'ORDER_CHANGE_NOT_ALLOWED', 'PREPARE_QUANTITY_INVALID', 'PREPARATION_ORDER_NOT_FOUND', 'VALIDATION_ERROR', 'FORBIDDEN',
]);

export function orderErrorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

/** Translation key for an order or preparation error; unknown codes get the generic text. */
export function orderErrorKey(error: unknown): string {
  const code = orderErrorCode(error);
  return code && knownErrorCodes.has(code) ? `orders.apiErrors.${code}` : 'orders.apiErrors.generic';
}

/** Data that an error code says is out of date, so it is refetched before the next try. */
export function staleDataOf(code: string | null): Array<'shift' | 'menu' | 'contexts' | 'order'> {
  switch (code) {
    case 'SHIFT_NOT_OPEN': return ['shift'];
    case 'MENU_ITEM_UNAVAILABLE': return ['menu'];
    case 'TABLE_UNAVAILABLE':
    case 'RENTAL_NOT_IN_USE': return ['contexts', 'order'];
    case 'ORDER_ALREADY_PAID':
    case 'ORDER_CHANGE_NOT_ALLOWED':
    case 'ORDER_ITEM_NOT_FOUND':
    case 'ORDER_NOT_FOUND': return ['order'];
    default: return [];
  }
}

/** Only line changes retry, once, after a network error: the request id makes the retry safe. */
export const retryOnceOnNetworkError = (failureCount: number, error: unknown) => failureCount < 1 && !(error instanceof ApiError);
