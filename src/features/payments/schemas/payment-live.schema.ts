import { z } from 'zod';

const id = z.int().positive();
const money = z.int().nonnegative();
const instant = z.iso.datetime();
const totals = {
  amount: money,
  collectedAmount: money,
  refundedAmount: money,
  dueAmount: money,
};

export const liveQrIntentSchema = z.strictObject({
  transactionId: id,
  orderId: id,
  orderCode: z.string(),
  amount: money.positive(),
  status: z.enum(['PENDING', 'SUCCEEDED', 'RECONCILIATION_REQUIRED', 'EXPIRED']),
  transferContent: z.string(),
  qrPayload: z.string(),
  expiresAt: instant,
});

export const livePaymentOrderSchema = z.strictObject({
  orderId: id,
  orderCode: z.string(),
  status: z.enum(['OPEN', 'PAID', 'CANCELLED']),
  serviceType: z.enum(['DINE_IN', 'STUDY_ROOM', 'TAKEAWAY']),
  currency: z.literal('VND'),
  totalAmount: money,
  collectedAmount: money,
  refundedAmount: money,
  dueAmount: money,
  sources: z.strictObject({
    items: z.strictObject({ ...totals, source: z.literal('ORDER_ITEMS'), orderId: id }),
    eventSurcharges: z.array(z.strictObject({
      ...totals, source: z.literal('EVENT_SURCHARGE'), eventSurchargeId: id, checkInId: id, unitPrice: money,
    })),
    roomRentals: z.array(z.strictObject({
      ...totals, source: z.literal('ROOM_RENTAL'), roomRentalId: id, roomId: id,
      checkedInAt: instant, checkedOutAt: instant.nullable(),
    })),
  }),
});

export const livePaymentSourcesSchema = livePaymentOrderSchema.extend({
  qrIntent: liveQrIntentSchema.extend({ confirmedRentalIds: z.array(id).optional() }).nullable(),
  reconciliationTransactions: z.array(z.strictObject({
    transactionId: id,
    method: z.enum(['CASH', 'BANK_TRANSFER']),
    amount: money.positive(),
  })),
});

export type LivePaymentSources = z.infer<typeof livePaymentSourcesSchema>;

const allocation = z.strictObject({
  orderId: id.optional(),
  eventSurchargeId: id.optional(),
  roomRentalId: id.optional(),
  amount: money.positive(),
}).refine((item) => [item.orderId, item.eventSurchargeId, item.roomRentalId].filter((value) => value !== undefined).length === 1);

export const liveCashInputSchema = z.strictObject({
  requestKey: z.string().min(1).max(128).refine((key) => key.trim() === key),
  amount: money.positive(),
  cashTendered: money.positive(),
  allocations: z.array(allocation).min(1).max(100),
}).refine((input) => input.allocations.reduce((sum, item) => sum + item.amount, 0) === input.amount);

export type LiveCashInput = z.infer<typeof liveCashInputSchema>;

export const liveCashResultSchema = z.strictObject({
  transactionId: id,
  transaction: z.strictObject({
    id, kind: z.literal('COLLECTION'), method: z.literal('CASH'), status: z.literal('SUCCEEDED'),
    amount: money.positive(), cashTendered: money.positive(), change: money, receivedInShiftId: id,
    targetOrderId: id, requestKey: z.string(), createdAt: instant,
    allocations: z.array(z.strictObject({
      id, amount: money, orderId: id.nullable(), eventSurchargeId: id.nullable(), roomRentalId: id.nullable(),
    })),
  }),
  change: money,
  order: livePaymentOrderSchema,
  replayed: z.boolean(),
});

export type LiveCashResult = z.infer<typeof liveCashResultSchema>;

const reconciliationItem = z.strictObject({
  transactionId: id, method: z.enum(['CASH', 'BANK_TRANSFER']), amount: money.positive(),
  bankReference: z.string().nullable(), transferContent: z.string().nullable(),
  receivedInShiftId: id.nullable(), reconciliationNote: z.string().nullable(),
  createdAt: instant, updatedAt: instant,
});
export type LiveReconciliationCase = z.infer<typeof reconciliationItem>;

export const liveReconciliationListSchema = z.strictObject({
  items: z.array(reconciliationItem),
  pagination: z.strictObject({ page: id, pageSize: id, totalItems: money, totalPages: money }),
});

export const liveResolutionSchema = reconciliationItem.extend({
  status: z.literal('SUCCEEDED'), receivedInShiftId: id, reconciliationNote: z.string(),
  allocations: liveCashResultSchema.shape.transaction.shape.allocations, fullyPaidOrderIds: z.array(id),
});
export const liveReturnSchema = z.strictObject({
  transactionId: id, status: z.literal('RETURNED'), returnReference: z.string(),
});
