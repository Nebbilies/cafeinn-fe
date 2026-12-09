import { z } from 'zod';

const vnd = z.string().regex(/^-?\d+$/);
const count = z.int().nonnegative();
export const reportSources = ['ORDER_ITEMS', 'EVENT_SURCHARGE', 'ROOM_RENTAL'] as const;
const amounts = z.object({ collected: vnd, refunded: vnd, net: vnd });
const totals = amounts.extend({
  orderCount: count,
  fullyCollectedOrderCount: count,
  partiallyCollectedOrderCount: count,
  unclassifiedOrderCount: count,
  averagePayment: z.string().regex(/^\d+\.\d{2}$/),
  sources: z.array(amounts.extend({ source: z.enum(reportSources) })),
});

export const revenueSchema = z.object({
  currency: z.literal('VND'),
  timeZone: z.literal('Asia/Ho_Chi_Minh'),
  viewerId: z.int(),
  generatedAt: z.iso.datetime(),
  filters: z.object({
    from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }),
    groupBy: z.enum(['day', 'month', 'year']),
    method: z.enum(['CASH', 'BANK_TRANSFER']).optional(),
    source: z.enum(reportSources).optional(),
    eventId: z.string().regex(/^[1-9]\d*$/).optional(),
    shiftId: z.string().regex(/^[1-9]\d*$/).optional(),
    orderId: z.string().regex(/^[1-9]\d*$/).optional(),
  }),
  dataStatus: z.enum(['COMPLETE', 'MISSING_DATA']),
  issues: z.array(z.string()),
  summary: totals,
  buckets: z.array(totals.extend({ period: z.string() })),
  items: z.array(z.object({
    kind: z.enum(['COLLECTION', 'REFUND']),
    id: z.int(), transactionId: z.int(), orderId: z.int(),
    occurredAt: z.iso.datetime(),
    source: z.enum(reportSources), method: z.enum(['CASH', 'BANK_TRANSFER']), shiftId: z.int(), amount: vnd,
  })),
  pagination: z.object({ page: z.int().positive(), pageSize: z.int().min(1).max(50), totalItems: count, totalPages: count }),
  bestSellingItems: z.object({
    status: z.enum(['COMPLETE', 'MISSING_DATA', 'FILTERED_OUT']),
    items: z.array(z.object({ menuItemId: z.int(), name: z.string(), quantity: z.int(), salesValue: vnd })),
  }),
});

export const metricsSchema = z.object({
  events: z.array(z.object({ name: z.string(), bookings: z.int(), arrivals: z.int(), noShowRate: z.number(), revenue: z.number() })),
  roomUtilization: z.array(z.object({ room: z.string(), slot: z.string(), utilizationRate: z.number() })),
  averagePreparationMinutes: z.number().nullable(),
  artists: z.array(z.object({ name: z.string(), events: z.int(), attendance: z.int(), revenue: z.number() })),
  shifts: z.array(z.object({ shiftId: z.int(), countedCash: z.number(), expectedCash: z.number(), explanation: z.string().nullable() })),
  dataStatus: z.enum(['COMPLETE', 'MISSING_DATA']),
  issues: z.array(z.string()),
});
