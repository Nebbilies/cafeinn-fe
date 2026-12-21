import { z } from 'zod';
import { ApiError } from '../../../shared/api/api-error.ts';
import { requestJson, requestStaffJson } from '../../../shared/api/http-client.ts';
import { queryString } from '../../../shared/api/query-string.ts';
import { liveOrdersEnabled, publicEnvironment } from '../../../shared/config/env.ts';
import { simulateRequest } from '../../room-bookings/index.ts';
import {
  liveAddItemsSchema, liveCurrentShiftSchema, liveMenuCategorySchema, liveMenuPageSchema, liveOpenOrderSchema, liveOrderSchema,
  livePlaceOrderSchema, liveRentalAvailabilityPageSchema, liveTablePageSchema, type LiveOrder,
} from '../schemas/order-live.schema.ts';
import {
  currentShiftSchema, openOrderSchema, orderSchema, placeOrderResultSchema, posMenuSchema, serviceContextsSchema,
  tableOrdersSchema, tableReleaseSchema,
  type CancelItemInput, type CancelOrderInput, type CurrentShift, type NewOrderLine, type Order, type OrderContext, type PlaceOrderResult, type PosMenu, type PosRental, type PosTable, type ServiceContexts,
  type TableOrders, type TableRelease,
} from '../schemas/order.schema.ts';
import {
  liveAddItemsBody, liveOrderEntryBody, mapLiveMenu, mapLiveOrder, mapLiveRentals, mapLiveShift, mapLiveTables, vietnamDateOf,
} from './orders.adapter.ts';

const base = publicEnvironment.apiBaseUrl;
const livePageSize = 50;
/** A safety stop for a runaway `totalPages`: a longer list is an error, not a cut-off. */
const maxLivePages = 40;

/** Reads page 1, then the rest in order until `totalPages` is reached. */
async function readAllPages<T extends { pagination: { totalPages: number } }>(fetchPage: (page: number) => Promise<T>): Promise<T[]> {
  const first = await fetchPage(1);
  // A silently shortened list would hide tables, dishes or rentals from the cashier.
  if (first.pagination.totalPages > maxLivePages) throw new Error(`The list has ${first.pagination.totalPages} pages, more than the ${maxLivePages} that are read.`);
  const pages = [first];
  for (let page = 2; page <= first.pagination.totalPages; page += 1) pages.push(await fetchPage(page));
  return pages;
}

async function fetchLiveTables(signal?: AbortSignal): Promise<PosTable[]> {
  const pages = await readAllPages(async (page) => liveTablePageSchema.parse(
    await requestStaffJson(`${base}/tables${queryString({ page, pageSize: livePageSize })}`, 'GET', undefined, signal)));
  return mapLiveTables(pages);
}

/** Rentals in use today: `GET /rooms/availability` lists the stays that occupy each room. */
async function fetchLiveRentals(signal?: AbortSignal): Promise<PosRental[]> {
  const date = vietnamDateOf(new Date());
  const pages = await readAllPages(async (page) => liveRentalAvailabilityPageSchema.parse(
    await requestStaffJson(`${base}/rooms/availability${queryString({ date, guestCount: 1, page, pageSize: livePageSize })}`, 'GET', undefined, signal)));
  return mapLiveRentals(pages);
}

/**
 * Tables and rentals name an order's context. They change rarely, so order reads share one load for a short time.
 * Each list is fetched on first use, without a request signal, so one cancelled read cannot fail the others.
 */
const contextCacheMs = 30_000;
type ContextCache = { at: number; tables?: Promise<PosTable[]>; rentals?: Promise<PosRental[]>; loadedTables?: PosTable[]; loadedRentals?: PosRental[] };
let contextCache: ContextCache | null = null;

export function resetLiveContextCache() {
  contextCache = null;
}

function contextList<K extends 'tables' | 'rentals'>(kind: K, load: () => Promise<NonNullable<ContextCache[K]> extends Promise<infer R> ? R : never>) {
  if (!contextCache || Date.now() - contextCache.at > contextCacheMs) contextCache = { at: Date.now() };
  const entry = contextCache;
  const cached = entry[kind] as Promise<never> | undefined;
  if (cached) return cached;
  const pending = load();
  (entry as Record<K, Promise<unknown>>)[kind] = pending;
  void pending.then((list) => { (entry as Record<string, unknown>)[kind === 'tables' ? 'loadedTables' : 'loadedRentals'] = list; }, () => undefined);
  // A failed read is not kept for the next one.
  pending.catch(() => { if (contextCache === entry) delete entry[kind]; });
  return pending;
}

const cachedTables = () => contextList('tables', () => fetchLiveTables());
const cachedRentals = () => contextList('rentals', () => fetchLiveRentals());

/**
 * Maps the order a write returned without waiting for the table or rental list: it uses a list that is already
 * loaded, otherwise the id stands in for the name, and the list is loaded in the background for the next read.
 */
function toOrderNow(order: LiveOrder): Order {
  const tablesNeeded = order.diningTableId !== null;
  const rentalsNeeded = order.roomRentalId !== null;
  if (tablesNeeded) void cachedTables().catch(() => undefined);
  if (rentalsNeeded) void cachedRentals().catch(() => undefined);
  const fresh = contextCache && Date.now() - contextCache.at <= contextCacheMs ? contextCache : null;
  return mapLiveOrder(order, { tables: fresh?.loadedTables ?? [], rentals: fresh?.loadedRentals ?? [] });
}

/** Maps a live order, loading only the context list that its service type needs. */
async function toOrder(order: LiveOrder, signal?: AbortSignal): Promise<Order> {
  try {
    return mapLiveOrder(order, {
      tables: order.diningTableId !== null ? await cachedTables() : [],
      rentals: order.roomRentalId !== null ? await cachedRentals() : [],
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    // The names are decoration: the order itself is still shown with its id.
    return mapLiveOrder(order);
  }
}

/** GET /shifts/current; live: 409 SHIFT_NOT_OPEN means no shift, not a failure. */
export async function getCurrentShift(signal?: AbortSignal): Promise<CurrentShift> {
  if (liveOrdersEnabled) {
    try {
      const { shift } = liveCurrentShiftSchema.parse(await requestStaffJson(`${base}/shifts/current`, 'GET', undefined, signal));
      return currentShiftSchema.parse({ shift: mapLiveShift(shift) });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && error.code === 'SHIFT_NOT_OPEN') return { shift: null };
      throw error;
    }
  }
  return currentShiftSchema.parse(await simulateRequest((backend) => backend.getCurrentShift(), signal));
}

/**
 * GET /pos/menu; live: the public catalog (`/public/menu/*`), because `/menu/items` needs a menu permission
 * that a sales employee does not have.
 */
export async function getPosMenu(signal?: AbortSignal): Promise<PosMenu> {
  if (liveOrdersEnabled) {
    const publicRead = (path: string) => requestJson(`${base}/public/menu/${path}`, { credentials: 'omit', cache: 'no-store', signal });
    const [categories, pages] = await Promise.all([
      publicRead('categories').then((body) => z.array(liveMenuCategorySchema).parse(body)),
      readAllPages(async (page) => liveMenuPageSchema.parse(await publicRead(`items${queryString({ page, pageSize: livePageSize })}`))),
    ]);
    return posMenuSchema.parse(mapLiveMenu(categories, pages));
  }
  return posMenuSchema.parse(await simulateRequest((backend) => backend.getMenu(), signal));
}

/** GET /pos/service-contexts; live: `GET /tables` and the rentals in use from `GET /rooms/availability`. */
export async function getServiceContexts(signal?: AbortSignal): Promise<ServiceContexts> {
  if (liveOrdersEnabled) {
    const [loadedTables, loadedRentals] = await Promise.all([fetchLiveTables(signal), fetchLiveRentals(signal)]);
    // Neither list says which context has an open order, so each occupied table and each rental is asked.
    // One failed lookup leaves only its own entry without an order.
    const openRef = async (query: { tableId: number } | { rentalId: number }) => {
      try {
        const { order } = liveOpenOrderSchema.parse(await requestStaffJson(`${base}/orders/open${queryString(query)}`, 'GET', undefined, signal));
        return order === null ? null : { id: order.id, code: order.code };
      } catch (error) {
        if (signal?.aborted) throw error;
        return null;
      }
    };
    const [tables, rentals] = await Promise.all([
      Promise.all(loadedTables.map(async (table) => table.occupancy === 'OCCUPIED' ? { ...table, openOrder: await openRef({ tableId: table.id }) } : table)),
      Promise.all(loadedRentals.map(async (rental) => ({ ...rental, openOrder: await openRef({ rentalId: rental.id }) }))),
    ]);
    // A fresh read also refreshes what order reads share.
    contextCache = { at: Date.now(), tables: Promise.resolve(tables), rentals: Promise.resolve(rentals) };
    return serviceContextsSchema.parse({ tables, rentals });
  }
  return serviceContextsSchema.parse(await simulateRequest((backend) => backend.getServiceContexts(), signal));
}

export async function getTableOrders(tableId: number, signal?: AbortSignal): Promise<TableOrders> {
  return tableOrdersSchema.parse(await simulateRequest((backend) => backend.getTableOrders(tableId), signal));
}

export async function releaseTable(tableId: number, visitId: number): Promise<TableRelease> {
  return tableReleaseSchema.parse(await simulateRequest((backend) => backend.releaseTable(tableId, visitId)));
}

/** GET /orders/:id */
export async function getOrder(id: number, signal?: AbortSignal): Promise<Order> {
  if (liveOrdersEnabled) {
    return orderSchema.parse(await toOrder(liveOrderSchema.parse(await requestStaffJson(`${base}/orders/${id}`, 'GET', undefined, signal)), signal));
  }
  return orderSchema.parse(await simulateRequest((backend) => backend.getOrder(id), signal));
}

/** GET /orders/open?tableId | rentalId */
export async function getOpenOrder(context: OrderContext, signal?: AbortSignal): Promise<Order | null> {
  if (liveOrdersEnabled) {
    // A takeaway order has no context to look up; its own id is read with `getOrder`.
    if (context.serviceType === 'TAKEAWAY') return null;
    const query = queryString(context.serviceType === 'DINE_IN' ? { tableId: context.tableId } : { rentalId: context.rentalId });
    const { order } = liveOpenOrderSchema.parse(await requestStaffJson(`${base}/orders/open${query}`, 'GET', undefined, signal));
    return order === null ? null : openOrderSchema.parse(await toOrder(order, signal));
  }
  return openOrderSchema.parse(await simulateRequest((backend) => backend.getOpenOrder(context), signal));
}

/** POST /orders: find or create the context's open order and add the lines (R3). */
export async function placeOrder(body: { context: OrderContext; lines: NewOrderLine[]; requestId: string }): Promise<PlaceOrderResult> {
  if (liveOrdersEnabled) {
    const { order, created } = livePlaceOrderSchema.parse(
      await requestStaffJson(`${base}/orders`, 'POST', liveOrderEntryBody(body.context, body.lines, body.requestId)));
    return placeOrderResultSchema.parse({ order: toOrderNow(order), created });
  }
  return placeOrderResultSchema.parse(await simulateRequest((backend) => backend.placeOrder(body)));
}

/** POST /orders/:id/items */
export async function addOrderItems(orderId: number, body: { lines: NewOrderLine[]; requestId: string }): Promise<Order> {
  if (liveOrdersEnabled) {
    const { order } = liveAddItemsSchema.parse(await requestStaffJson(`${base}/orders/${orderId}/items`, 'POST', liveAddItemsBody(body.lines, body.requestId)));
    return orderSchema.parse(toOrderNow(order));
  }
  return orderSchema.parse(await simulateRequest((backend) => backend.addOrderItems(orderId, body)));
}

/** POST /orders/:id/items/:itemId/cancel: cancel unprepared units with a reason (BL-062 X1–X5). */
export async function cancelOrderItem(orderId: number, itemId: number, body: CancelItemInput, signal?: AbortSignal): Promise<Order> {
  return orderSchema.parse(await simulateRequest((backend) => backend.cancelOrderItem(orderId, itemId, body), signal));
}

/** POST /orders/:id/cancel: cancel every remaining unit of an unpaid order (BL-062 X6). */
export async function cancelOrder(orderId: number, body: CancelOrderInput, signal?: AbortSignal): Promise<Order> {
  return orderSchema.parse(await simulateRequest((backend) => backend.cancelOrder(orderId, body), signal));
}
