import { z } from 'zod';

const id = z.union([z.string(), z.int()]);
const amounts = z.object({ totalCollections: z.number(), totalRefunds: z.number() });
export const revenueSchema = z.object({
  summary: amounts.extend({ netCollection: z.number(), uniqueOrdersCount: z.int().nonnegative(), averageOrderValue: z.number() }),
  sources: z.array(amounts.extend({ source: z.enum(['FOOD_BEVERAGE', 'EVENT_SURCHARGE', 'STUDY_ROOM']) })),
  buckets: z.array(amounts.extend({ period: z.string() })),
  refunds: z.array(z.object({ id, originalOrderId: id, occurredAt: z.iso.datetime({ offset: true }), amount: z.number() })),
  topItems: z.array(z.object({ name: z.string(), quantity: z.number() })),
});

export const metricsSchema = z.object({
  events: z.array(z.object({ name: z.string(), bookings: z.int(), arrivals: z.int(), noShowRate: z.number(), revenue: z.number() })),
  roomUtilization: z.array(z.object({ room: z.string(), slot: z.string(), utilizationRate: z.number() })),
  averagePreparationMinutes: z.number().nullable(),
  artists: z.array(z.object({ name: z.string(), events: z.int(), attendance: z.int(), revenue: z.number() })),
  shifts: z.array(z.object({ shiftId: id, countedCash: z.number(), expectedCash: z.number(), explanation: z.string().nullable() })),
});
