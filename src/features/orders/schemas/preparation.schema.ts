import { z } from 'zod';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';
import { orderItemSchema, orderStatusSchema, serviceTypeSchema } from './order.schema.ts';

// Preparation queue DTOs (BL-059), proposed in docs/pos-and-preparation.md.

const isoInstant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();

export const preparationTabSchema = z.enum(['pending', 'prepared']);

export const preparationOrderSummarySchema = z.object({
  orderId: z.number().int(),
  code: z.string(),
  serviceType: serviceTypeSchema,
  /** "B01", "P02 · Phòng Lá"; null for takeaway. */
  location: z.string().nullable(),
  status: orderStatusSchema,
  pendingUnits: count,
  preparedUnits: count,
  /** F19: units on hold for a refund, out of `pendingUnits`. The live preparation API does not send it. */
  refundHeldUnits: count.default(0),
  /** R17: send time of the oldest line still to prepare; null when nothing is pending. */
  oldestPendingAt: isoInstant.nullable(),
  deadlineAt: isoInstant.nullable(),
});

export const preparationQueueSchema = z.object({
  items: z.array(preparationOrderSummarySchema),
  counts: z.object({ pending: count, prepared: count }),
  serverTime: isoInstant,
  pagination: paginationSchema.optional(),
});

export const preparationOrderSchema = preparationOrderSummarySchema.extend({
  createdAt: isoInstant,
  serverTime: isoInstant.optional(),
  items: z.array(orderItemSchema),
  waitThresholdMinutes: z.number().int().positive(),
});

export const prepareResultSchema = z.object({ order: preparationOrderSchema, alreadyProcessed: z.boolean() });

export type PreparationTab = z.infer<typeof preparationTabSchema>;
export type PreparationOrderSummary = z.infer<typeof preparationOrderSummarySchema>;
export type PreparationQueue = z.infer<typeof preparationQueueSchema>;
export type PreparationOrder = z.infer<typeof preparationOrderSchema>;
export type PrepareResult = z.infer<typeof prepareResultSchema>;

/** Request types. */
export type PreparationCriteria = { tab: PreparationTab; search: string; serviceType: z.infer<typeof serviceTypeSchema> | null; page?: number; pageSize?: number };
export type PrepareRequest = { operationId: string; lines: { orderItemId: number; quantity: number }[] };
export type FixturePrepareRequest = PrepareRequest | { operationId: string; all: true; throughOrderItemId: number };
