import { z } from 'zod';

// Order DTOs follow the proposed contract in docs/pos-and-preparation.md. API functions parse
// responses with them, so a contract drift fails at the boundary instead of inside components.

const isoInstant = z.iso.datetime({ offset: true });
const money = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
const id = z.number().int();
const codeRef = z.object({ id, code: z.string() });
const roomRef = z.object({ id, code: z.string(), name: z.string() });

export const serviceTypeSchema = z.enum(['DINE_IN', 'STUDY_ROOM', 'TAKEAWAY']);
export const orderStatusSchema = z.enum(['OPEN', 'PAID', 'CANCELLED']);
export const menuItemStatusSchema = z.enum(['AVAILABLE', 'OUT_OF_STOCK', 'DISCONTINUED']);
/** REFUND_HELD and REFUNDED (BL-062 F19): nothing left to prepare, no prepared unit, and units on hold or refunded. */
export const orderItemStatusSchema = z.enum(['PENDING', 'PREPARED', 'CANCELLED', 'REFUND_HELD', 'REFUNDED']);
export const orderActionSchema = z.enum(['ADD_ITEMS', 'CANCEL_ITEMS', 'CANCEL_ORDER', 'PAY', 'REQUEST_REFUND']);
/** Why "Hủy đơn" is not offered (BL-062 X3, X6). */
export const cancelBlockerSchema = z.enum(['ITEMS_PREPARED', 'OTHER_CHARGES', 'PAYMENT_IN_PROGRESS']);
/** Derived by the server from the order and its collections (BL-060 D6). */
export const orderPaymentStateSchema = z.enum(['UNPAID', 'AWAITING_BANK', 'NEEDS_RECONCILIATION', 'PAID', 'CANCELLED']);

export const menuCategorySchema = z.object({ id, name: z.string() });
export const menuItemSchema = z.object({ id, categoryId: id, name: z.string(), unitPrice: money, status: menuItemStatusSchema });
export const posMenuSchema = z.object({ categories: z.array(menuCategorySchema), items: z.array(menuItemSchema) });

export const posTableSchema = z.object({
  id,
  code: z.string(),
  seats: z.number().int().positive(),
  area: z.object({ id, name: z.string(), kind: z.enum(['REGULAR', 'ACOUSTIC']), status: z.enum(['ACTIVE', 'INACTIVE']) }),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  occupancy: z.enum(['VACANT', 'OCCUPIED']),
  openOrder: codeRef.nullable(),
  visitId: id.nullable(),
  latestPaidOrder: codeRef.nullable(),
  hasOrderHistory: z.boolean(),
});

const tableBlockerSchema = codeRef.extend({ unpaid: z.boolean(), pendingUnits: count });

export const tableOrdersSchema = z.object({
  table: posTableSchema,
  orders: z.array(codeRef.extend({
    visitId: id.nullable(), paymentState: orderPaymentStateSchema, createdAt: isoInstant, pendingUnits: count,
  })),
  blockers: z.array(tableBlockerSchema),
});

export const tableReleaseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('RELEASED') }),
  z.object({ status: z.literal('STALE_VISIT') }),
  z.object({ status: z.literal('BLOCKED'), blockers: z.array(tableBlockerSchema) }),
]);

export const posRentalSchema = z.object({
  id,
  room: roomRef,
  booking: codeRef.nullable(),
  contactName: z.string(),
  openOrder: codeRef.nullable(),
});

export const serviceContextsSchema = z.object({ tables: z.array(posTableSchema), rentals: z.array(posRentalSchema) });

export const currentShiftSchema = z.object({
  shift: z.object({ id, code: z.string(), openedAt: isoInstant, employeeName: z.string(), openingCash: z.number().int().nonnegative() }).nullable(),
});

/** A sent line. The counts satisfy the ERD CHECK `prepared + cancelled <= quantity`. */
export const orderItemSchema = z.object({
  id,
  menuItem: z.object({ id, name: z.string() }),
  quantity: z.number().int().positive(),
  preparedQuantity: count,
  cancelledQuantity: count,
  remainingQuantity: count,
  /** F19: unprepared units on hold for a refund, and refunded ones. The live preparation API does not send them. */
  refundHeldQuantity: count.default(0),
  refundedQuantity: count.default(0),
  minQuantity: count,
  unitPrice: money,
  amount: money,
  notes: z.string().nullable(),
  createdAt: isoInstant,
  status: orderItemStatusSchema,
}).refine(
  (item) => item.preparedQuantity + item.cancelledQuantity <= item.quantity
    && item.remainingQuantity === item.quantity - item.preparedQuantity - item.cancelledQuantity - item.refundHeldQuantity - item.refundedQuantity
    && item.minQuantity === item.preparedQuantity + item.cancelledQuantity,
  { message: 'Inconsistent line counts' },
);

export const orderSchema = z.object({
  id,
  code: z.string(),
  serviceType: serviceTypeSchema,
  table: z.object({ id, code: z.string(), areaName: z.string() }).nullable(),
  rental: z.object({ id, room: roomRef, booking: codeRef.nullable() }).nullable(),
  status: orderStatusSchema,
  paymentState: orderPaymentStateSchema,
  createdAt: isoInstant,
  shiftId: id.nullable(),
  items: z.array(orderItemSchema),
  surcharges: z.array(z.object({ id, label: z.string(), unitPrice: money, quantity: z.number().int().positive(), amount: money })),
  /** `refunded`: completed refunds; they never change `total`, `paid` or `due` (F16). */
  amounts: z.object({ items: money, surcharges: money, roomCharge: money, total: money, paid: money, due: money, refunded: money }),
  preparation: z.object({ pendingUnits: count, preparedUnits: count, cancelledUnits: count }),
  allowedActions: z.array(orderActionSchema),
  cancelBlockers: z.array(cancelBlockerSchema),
});

export const placeOrderResultSchema = z.object({ order: orderSchema, created: z.boolean() });
export const openOrderSchema = orderSchema.nullable();

export type ServiceType = z.infer<typeof serviceTypeSchema>;
export type OrderStatus = z.infer<typeof orderStatusSchema>;
export type MenuItemStatus = z.infer<typeof menuItemStatusSchema>;
export type OrderItemStatus = z.infer<typeof orderItemStatusSchema>;
export type OrderAction = z.infer<typeof orderActionSchema>;
export type CancelBlocker = z.infer<typeof cancelBlockerSchema>;
export type OrderPaymentState = z.infer<typeof orderPaymentStateSchema>;
export type MenuCategory = z.infer<typeof menuCategorySchema>;
export type MenuItem = z.infer<typeof menuItemSchema>;
export type PosMenu = z.infer<typeof posMenuSchema>;
export type PosTable = z.infer<typeof posTableSchema>;
export type TableOrders = z.infer<typeof tableOrdersSchema>;
export type TableBlocker = z.infer<typeof tableBlockerSchema>;
export type TableRelease = z.infer<typeof tableReleaseSchema>;
export type PosRental = z.infer<typeof posRentalSchema>;
export type ServiceContexts = z.infer<typeof serviceContextsSchema>;
export type CurrentShift = z.infer<typeof currentShiftSchema>;
export type OrderItem = z.infer<typeof orderItemSchema>;
export type Order = z.infer<typeof orderSchema>;
export type PlaceOrderResult = z.infer<typeof placeOrderResultSchema>;

/** Request types (not parsed: the client builds them). */
export type OrderContext =
  | { serviceType: 'DINE_IN'; tableId: number }
  | { serviceType: 'STUDY_ROOM'; rentalId: number }
  | { serviceType: 'TAKEAWAY' };
export type NewOrderLine = { menuItemId: number; quantity: number; notes: string | null };
export type CancelItemInput = { quantity: number; reason: string; requestId: string };
export type CancelOrderInput = { reason: string; requestId: string };
