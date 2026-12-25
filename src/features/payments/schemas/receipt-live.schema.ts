import { z } from 'zod';

const id = z.int().positive();
const money = z.int().nonnegative();
const time = z.iso.datetime();
const source = { orderId: id, orderCode: z.string(), allocatedAmount: money };
const copyKind = z.enum(['ORIGINAL', 'COPY']);
export const liveReceiptSchema = z.strictObject({
  receiptId: id, transactionId: id, transactionCode: z.string(), issuedAt: time,
  transactionCreatedAt: time, documentLabel: z.string(), isLegalInvoice: z.literal(false),
  disclaimer: z.string(), copyKind, isCopy: z.boolean(), currency: z.literal('VND'),
  payment: z.strictObject({ method: z.enum(['CASH', 'BANK_TRANSFER']), cashTendered: money.nullable(),
    change: money.nullable(), transferContent: z.string().nullable(), bankReference: z.string().nullable() }),
  groups: z.strictObject({
    items: z.array(z.strictObject({ ...source, lines: z.array(z.strictObject({ orderItemId: id,
      menuItemName: z.string(), quantity: id, unitPrice: money, lineTotal: money })) })),
    surcharges: z.array(z.strictObject({ ...source, eventSurchargeId: id, checkInId: id, unitPrice: money, amount: money })),
    roomCharges: z.array(z.strictObject({ ...source, roomRentalId: id, roomId: id, roomCode: z.string(),
      roomName: z.string(), checkedInAt: time, checkedOutAt: time.nullable(), amount: money })),
    discounts: z.array(z.strictObject({ code: z.string(), label: z.string(), amount: money })),
  }),
  totals: z.strictObject({ itemsAmount: money, surchargesAmount: money, roomChargesAmount: money,
    discountAmount: money, transactionAmount: id }),
});
export const receiptDeliverySchema = z.strictObject({
  receiptId: id, transactionId: id, channel: z.enum(['PRINT', 'EMAIL']), status: z.enum(['READY_TO_PRINT', 'DELIVERED']),
  recipient: z.string().nullable(), deliveredAt: time, retryable: z.literal(false), receipt: liveReceiptSchema,
});
export type LiveReceipt = z.infer<typeof liveReceiptSchema>;

export const liveReceiptEmailLimit = 100;
export const liveReceiptRecipient = z.string().trim().toLowerCase().max(liveReceiptEmailLimit).pipe(z.email());
