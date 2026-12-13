import { simulateRequest } from '../../room-bookings/index.ts';
import {
  currentShiftSchema, openOrderSchema, orderSchema, placeOrderResultSchema, posMenuSchema, serviceContextsSchema,
  tableOrdersSchema, tableReleaseSchema,
  type CurrentShift, type NewOrderLine, type Order, type OrderContext, type PlaceOrderResult, type PosMenu, type ServiceContexts,
  type TableOrders, type TableRelease,
} from '../schemas/order.schema.ts';

// Order endpoints (proposed contract in docs/pos-and-preparation.md, permission `sales.manage`).
// Backed by the shared fixture until the backend exists; replace each body with a `staffRequest` call.

/** GET /cashier-shifts/current */
export async function getCurrentShift(signal?: AbortSignal): Promise<CurrentShift> {
  return currentShiftSchema.parse(await simulateRequest((backend) => backend.getCurrentShift(), signal));
}

/** GET /pos/menu */
export async function getPosMenu(signal?: AbortSignal): Promise<PosMenu> {
  return posMenuSchema.parse(await simulateRequest((backend) => backend.getMenu(), signal));
}

/** GET /pos/service-contexts */
export async function getServiceContexts(signal?: AbortSignal): Promise<ServiceContexts> {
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
  return orderSchema.parse(await simulateRequest((backend) => backend.getOrder(id), signal));
}

/** GET /orders/open?tableId | rentalId */
export async function getOpenOrder(context: OrderContext, signal?: AbortSignal): Promise<Order | null> {
  return openOrderSchema.parse(await simulateRequest((backend) => backend.getOpenOrder(context), signal));
}

/** POST /orders: find or create the context's open order and add the lines (R3). */
export async function placeOrder(body: { context: OrderContext; lines: NewOrderLine[]; requestId: string }): Promise<PlaceOrderResult> {
  return placeOrderResultSchema.parse(await simulateRequest((backend) => backend.placeOrder(body)));
}

/** POST /orders/:id/items */
export async function addOrderItems(orderId: number, body: { lines: NewOrderLine[]; requestId: string }): Promise<Order> {
  return orderSchema.parse(await simulateRequest((backend) => backend.addOrderItems(orderId, body)));
}

/** PATCH /orders/:id/items/:itemId (R8a, absolute quantity) */
export async function changeOrderItem(orderId: number, itemId: number, body: { quantity: number; requestId: string }): Promise<Order> {
  return orderSchema.parse(await simulateRequest((backend) => backend.changeOrderItem(orderId, itemId, body)));
}
