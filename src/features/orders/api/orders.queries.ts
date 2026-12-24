import { queryOptions, skipToken } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import type { Order, OrderContext } from '../schemas/order.schema.ts';
import { getCurrentShift, getOpenOrder, getOrder, getPosMenu, getServiceContexts, getTableOrders } from './orders.api.ts';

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
  tableOrdersAll: ['private', 'orders', 'table-orders'] as const,
  tableOrders: (id: number | null, generation: string | null) => ['private', 'orders', 'table-orders', generation, id] as const,
};

/**
 * Cache entries an order write fills from the order the server returned: its detail and, for a
 * table or room, the context's open order (null once the order is no longer open). The POS reads the
 * cart from the open-order entry, so a line's next − must see this order, not a pending refetch.
 */
export function orderCacheEntries(order: Order, context?: OrderContext): [queryKey: readonly unknown[], value: Order | null][] {
  const entries: [readonly unknown[], Order | null][] = [[orderKeys.detail(order.id), order]];
  if (context && context.serviceType !== 'TAKEAWAY') entries.push([orderKeys.open(context), order.status === 'OPEN' ? order : null]);
  return entries;
}

/** The cart shows preparation progress, so an order is refreshed while the POS shows it. */
export const orderRefreshMs = 15_000;

export function currentShiftQueryOptions() {
  return queryOptions({ queryKey: orderKeys.shift, queryFn: ({ signal }) => getCurrentShift(signal, 'fixture'), staleTime: 30_000, refetchInterval: 60_000 });
}

/** The catalog changes rarely during a shift; an unavailable item is also caught on confirmation. */
export function posMenuQueryOptions() {
  return queryOptions({ queryKey: orderKeys.menu, queryFn: ({ signal }) => getPosMenu(signal), staleTime: 60_000 });
}

/** Tables and rentals in use change often: always fetched fresh when the context dialog opens. */
export function serviceContextsQueryOptions() {
  return queryOptions({ queryKey: orderKeys.contexts, queryFn: ({ signal }) => getServiceContexts(signal), staleTime: 0 });
}

export function tableOrdersQueryOptions(
  id: number | null,
  session: { permissions: readonly string[]; sessionGeneration: string } | null | undefined,
) {
  const generation = session?.permissions.includes('sales.manage') ? session.sessionGeneration : null;
  return queryOptions({
    queryKey: orderKeys.tableOrders(id, generation),
    queryFn: id !== null && generation !== null ? ({ signal }) => getTableOrders(id, signal) : skipToken,
    staleTime: 0,
    retry: false,
  });
}

export function orderQueryOptions(id: number) {
  return queryOptions({ queryKey: orderKeys.detail(id), queryFn: ({ signal }) => getOrder(id, signal), staleTime: 5_000, retry: false, refetchInterval: orderRefreshMs });
}

export function openOrderQueryOptions(context: OrderContext) {
  return queryOptions({ queryKey: orderKeys.open(context), queryFn: ({ signal }) => getOpenOrder(context, signal), staleTime: 5_000, retry: false, refetchInterval: orderRefreshMs });
}

const knownErrorCodes = new Set([
  'SHIFT_NOT_OPEN', 'TABLE_UNAVAILABLE', 'RENTAL_NOT_IN_USE', 'MENU_ITEM_UNAVAILABLE', 'ORDER_NOT_FOUND', 'ORDER_ITEM_NOT_FOUND',
  'ORDER_ALREADY_PAID', 'ORDER_CHANGE_NOT_ALLOWED', 'ORDER_CANCELLED', 'CANCEL_QUANTITY_EXCEEDED', 'ORDER_NOT_CANCELLABLE', 'PAYMENT_PENDING', 'PAYMENT_NEEDS_RECONCILIATION', 'PREPARE_QUANTITY_INVALID', 'PREPARATION_ORDER_NOT_FOUND', 'PREPARATION_CHANGED', 'PREPARATION_OPERATION_CONFLICT', 'PREPARATION_SETTINGS_INVALID', 'INVALID_INPUT', 'FORBIDDEN',
  'ORDER_NOT_OPEN', 'ORDER_REQUEST_CONFLICT', 'AREA_UNAVAILABLE', 'TABLE_NOT_FOUND', 'RENTAL_NOT_FOUND',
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
    case 'AREA_UNAVAILABLE':
    case 'TABLE_NOT_FOUND':
    case 'RENTAL_NOT_FOUND':
    case 'RENTAL_NOT_IN_USE': return ['contexts', 'order'];
    case 'ORDER_NOT_OPEN':
    case 'ORDER_ALREADY_PAID':
    case 'ORDER_CHANGE_NOT_ALLOWED':
    case 'ORDER_CANCELLED':
    case 'CANCEL_QUANTITY_EXCEEDED':
    case 'ORDER_NOT_CANCELLABLE':
    case 'PAYMENT_PENDING':
    case 'PAYMENT_NEEDS_RECONCILIATION':
    case 'ORDER_ITEM_NOT_FOUND':
    case 'ORDER_NOT_FOUND': return ['order'];
    default: return [];
  }
}

/** Only line changes retry, once, after a network error: the request id makes the retry safe. */
export const retryOnceOnNetworkError = (failureCount: number, error: unknown) => failureCount < 1 && !(error instanceof ApiError);
