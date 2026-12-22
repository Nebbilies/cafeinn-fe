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
  qrIntent: liveQrIntentSchema.nullable(),
  reconciliationTransactions: z.array(z.strictObject({
    transactionId: id,
    method: z.enum(['CASH', 'BANK_TRANSFER']),
    amount: money.positive(),
  })),
});

export type LivePaymentSources = z.infer<typeof livePaymentSourcesSchema>;
