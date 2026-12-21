import { z } from 'zod';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';

// Wire shapes of the live order, shift, menu, table and rental-availability responses (BL-058). The
// adapter maps them to the POS types in order.schema.ts, so components never see these.

const id = z.number().int();
const money = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
const instant = z.iso.datetime({ offset: true });

export const liveOrderLineSchema = z.object({
  id,
  menuItemId: id,
  menuItemName: z.string(),
  quantity: count,
  preparedQuantity: count,
  cancelledQuantity: count,
  remainingQuantity: count,
  status: z.enum(['PENDING', 'PREPARED', 'CANCELLED']),
  unitPrice: money,
  lineTotal: money,
  notes: z.string().nullable(),
  createdAt: instant,
});

export const liveOrderSchema = z.object({
  id,
  code: z.string(),
  serviceType: z.enum(['DINE_IN', 'STUDY_ROOM', 'TAKEAWAY']),
  status: z.enum(['OPEN', 'PAID', 'CANCELLED']),
  diningTableId: id.nullable(),
  roomRentalId: id.nullable(),
  createdInShiftId: id,
  createdAt: instant,
  updatedAt: instant,
  itemsAmount: money,
  surchargeAmount: money,
  roomCharge: money,
  totalAmount: money,
  paidAmount: money,
  refundedAmount: money,
  dueAmount: money,
  surcharges: z.array(z.object({ id, amount: money })),
  roomCharges: z.array(z.object({ rentalId: id, roomId: id, amount: money })),
  items: z.array(liveOrderLineSchema),
});

/** GET /orders/open */
export const liveOpenOrderSchema = z.object({ order: liveOrderSchema.nullable() });
/** POST /orders */
export const livePlaceOrderSchema = z.object({ order: liveOrderSchema, created: z.boolean() });
/** POST /orders/:id/items */
export const liveAddItemsSchema = z.object({ order: liveOrderSchema });

/** GET /shifts/current: only what the POS shows; the cash breakdown is ignored. */
export const liveCurrentShiftSchema = z.object({
  shift: z.object({ id, openedAt: instant, openingBalance: money }),
});

export const liveMenuCategorySchema = z.object({ id: z.number().int().positive(), name: z.string() });
export const liveMenuPageSchema = z.object({
  items: z.array(z.object({
    id: z.number().int().positive(),
    name: z.string(),
    category: liveMenuCategorySchema,
    unitPrice: money,
    status: z.enum(['AVAILABLE', 'OUT_OF_STOCK']),
  })),
  pagination: paginationSchema,
});

/** GET /tables */
export const liveTablePageSchema = z.object({
  items: z.array(z.object({
    id,
    areaId: id,
    areaName: z.string(),
    areaStatus: z.enum(['ACTIVE', 'INACTIVE']),
    code: z.string(),
    seats: z.number().int().positive(),
    status: z.enum(['ACTIVE', 'INACTIVE']),
    occupancy: z.enum(['VACANT', 'OCCUPIED']),
  })),
  pagination: paginationSchema,
});

/** GET /rooms/availability (staff): rooms with the stays that occupy them. */
export const liveRentalAvailabilityPageSchema = z.object({
  items: z.array(z.object({
    id,
    code: z.string(),
    name: z.string(),
    busyIntervals: z.array(z.object({
      status: z.string(),
      bookingId: id.optional(),
      bookingCode: z.string().optional(),
      rentalId: id.optional(),
      contactName: z.string().nullable().optional(),
    })),
  })),
  pagination: paginationSchema,
});

export type LiveOrder = z.infer<typeof liveOrderSchema>;
export type LiveMenuPage = z.infer<typeof liveMenuPageSchema>;
export type LiveTablePage = z.infer<typeof liveTablePageSchema>;
export type LiveRentalAvailabilityPage = z.infer<typeof liveRentalAvailabilityPageSchema>;
