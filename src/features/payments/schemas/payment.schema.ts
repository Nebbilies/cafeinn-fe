import { z } from 'zod';

// Payment and receipt DTOs follow the proposed contract in docs/payment-and-receipts.md. API
// functions parse responses with them, so a contract drift fails at the boundary.

const isoInstant = z.iso.datetime({ offset: true });
const money = z.number().int().nonnegative();
const id = z.number().int();
const roomName = z.object({ code: z.string(), name: z.string() });
const shiftRef = z.object({ id, code: z.string() });

export const paymentStateSchema = z.enum(['UNPAID', 'AWAITING_BANK', 'NEEDS_RECONCILIATION', 'PAID', 'CANCELLED']);
export const paymentMethodSchema = z.enum(['CASH', 'BANK_TRANSFER']);
export const paymentStatusSchema = z.enum(['PENDING', 'CONFIRMED', 'NEEDS_RECONCILIATION', 'CANCELLED']);
export const reconciliationReasonSchema = z.enum([
  'ORDER_UPDATE_FAILED', 'AMOUNT_MISMATCH', 'REFERENCE_MISMATCH', 'SOURCE_INVALID', 'LATE_PAYMENT', 'NO_OPEN_SHIFT',
]);
export const paymentActionSchema = z.enum(['PAY_CASH', 'PAY_QR']);
export const paymentBlockerSchema = z.enum([
  'SHIFT_NOT_OPEN', 'ORDER_ALREADY_PAID', 'ORDER_CANCELLED', 'NOTHING_TO_COLLECT', 'PAYMENT_PENDING', 'PAYMENT_NEEDS_RECONCILIATION',
]);
export const receiptChannelSchema = z.enum(['VIEW', 'PRINT', 'EMAIL']);
/** BL-062 refund request states; the refund feature owns the full request DTO. */
export const paymentRefundStatusSchema = z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMPLETED', 'FAILED']);

/** A refund request of the order as BH06 and the order detail list it (F16, D10). */
export const paymentRefundSchema = z.object({
  id,
  code: z.string(),
  status: paymentRefundStatusSchema,
  processing: z.boolean(),
  amount: money,
  /** The refund's method once it was executed; null before. */
  method: z.enum(['CASH', 'BANK_TRANSFER']).nullable(),
  completedAt: isoInstant.nullable(),
});

export const paymentOrderSchema = z.object({
  id,
  code: z.string(),
  serviceType: z.enum(['DINE_IN', 'STUDY_ROOM', 'TAKEAWAY']),
  status: z.enum(['OPEN', 'PAID', 'CANCELLED']),
  table: z.object({ id, code: z.string() }).nullable(),
  rental: z.object({ id, room: roomName, booking: z.object({ code: z.string() }).nullable() }).nullable(),
});

export const paymentItemSchema = z.object({
  id,
  name: z.string(),
  notes: z.string().nullable(),
  quantity: z.number().int().positive(),
  cancelledQuantity: z.number().int().nonnegative(),
  unitPrice: money,
  amount: money,
});
export const paymentSurchargeSchema = z.object({ id, label: z.string(), unitPrice: money, quantity: z.number().int().positive(), amount: money });
export const paymentRoomChargeSchema = z.object({
  rentalId: id, room: roomName, checkedInAt: isoInstant, checkedOutAt: isoInstant, billedMinutes: z.number().int().nonnegative(), amount: money,
});

export const paymentSummarySchema = z.object({
  order: paymentOrderSchema,
  paymentState: paymentStateSchema,
  items: z.array(paymentItemSchema),
  surcharges: z.array(paymentSurchargeSchema),
  roomCharges: z.array(paymentRoomChargeSchema),
  amounts: z.object({ items: money, surcharges: money, roomCharge: money, total: money, paid: money, due: money, refunded: money }),
  activePayment: z.object({ id, code: z.string(), status: z.enum(['PENDING', 'NEEDS_RECONCILIATION']) }).nullable(),
  /** Every collection of the order still in reconciliation, oldest first (a late transfer is one of its own). */
  unresolvedPayments: z.array(z.object({ id, code: z.string(), method: paymentMethodSchema, amount: money, reconciliationReason: reconciliationReasonSchema })),
  lastPayment: z.object({ id, code: z.string(), method: paymentMethodSchema, amount: money, receiptId: id.nullable() }).nullable(),
  shift: shiftRef.nullable(),
  allowedActions: z.array(paymentActionSchema),
  blockers: z.array(paymentBlockerSchema),
  /** Refund requests of the order, oldest first; they never change the receipt (F16). */
  refunds: z.array(paymentRefundSchema),
});

/** A collection (GIAO_DICH). Cash carries the amount handed over and the change; a transfer has neither. */
export const paymentSchema = z.object({
  id,
  code: z.string(),
  method: paymentMethodSchema,
  status: paymentStatusSchema,
  amount: money,
  cashReceived: money.nullable(),
  change: money.nullable(),
  transferContent: z.string().nullable(),
  bankReference: z.string().nullable(),
  reconciliationReason: reconciliationReasonSchema.nullable(),
  reportedAmount: money.nullable(),
  shift: shiftRef,
  createdAt: isoInstant,
  /** The latest refund request on this collection that is not rejected (BH05Reconcile, F20). */
  refundRequest: z.object({ id, code: z.string(), status: paymentRefundStatusSchema, processing: z.boolean().optional() }).nullable(),
  /** Set when a full refund resolved a collection in reconciliation (F20). */
  resolvedAt: isoInstant.nullable(),
}).refine(
  (payment) => (payment.method === 'CASH'
    ? payment.cashReceived !== null && payment.cashReceived >= payment.amount && payment.change === payment.cashReceived - payment.amount
    : payment.cashReceived === null && payment.change === null),
  { message: 'Inconsistent cash fields' },
);

export const qrInstructionSchema = z.object({
  imageDataUrl: z.string().startsWith('data:image/'),
  transferContent: z.string(),
  amount: money,
  accountLabel: z.string(),
  expiresAt: isoInstant.nullable(),
});

export const paymentResultSchema = z.object({ payment: paymentSchema, summary: paymentSummarySchema });
export const qrResultSchema = z.object({ payment: paymentSchema, qr: qrInstructionSchema, summary: paymentSummarySchema });
export const paymentDetailSchema = z.object({ payment: paymentSchema, qr: qrInstructionSchema.nullable(), summary: paymentSummarySchema });

export const receiptSchema = z.object({
  id,
  code: z.string(),
  paymentId: id,
  issuedAt: isoInstant,
  order: paymentOrderSchema,
  shift: shiftRef,
  items: z.array(paymentItemSchema),
  surcharges: z.array(paymentSurchargeSchema),
  roomCharges: z.array(paymentRoomChargeSchema),
  amounts: z.object({ items: money, surcharges: money, roomCharge: money, total: money }),
  method: paymentMethodSchema,
  amountReceived: money,
  change: money,
  bankReference: z.string().nullable(),
});

export const receiptResultSchema = z.object({ receipt: receiptSchema, firstIssue: z.boolean() });
export const orderReceiptSchema = receiptSchema.nullable();

export type PaymentState = z.infer<typeof paymentStateSchema>;
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;
export type ReconciliationReason = z.infer<typeof reconciliationReasonSchema>;
export type PaymentAction = z.infer<typeof paymentActionSchema>;
export type PaymentBlocker = z.infer<typeof paymentBlockerSchema>;
export type ReceiptChannel = z.infer<typeof receiptChannelSchema>;
export type PaymentRefund = z.infer<typeof paymentRefundSchema>;
export type PaymentRefundStatus = z.infer<typeof paymentRefundStatusSchema>;
export type PaymentOrder = z.infer<typeof paymentOrderSchema>;
export type PaymentItem = z.infer<typeof paymentItemSchema>;
export type PaymentSummary = z.infer<typeof paymentSummarySchema>;
export type Payment = z.infer<typeof paymentSchema>;
export type QrInstruction = z.infer<typeof qrInstructionSchema>;
export type PaymentResult = z.infer<typeof paymentResultSchema>;
export type QrResult = z.infer<typeof qrResultSchema>;
export type PaymentDetail = z.infer<typeof paymentDetailSchema>;
export type Receipt = z.infer<typeof receiptSchema>;
export type ReceiptResult = z.infer<typeof receiptResultSchema>;

/** Fixture-only demo events of the bank simulator (D9). */
export const bankDemoEventSchema = z.enum(['EXACT', 'WRONG_AMOUNT', 'DUPLICATE', 'LATE', 'ORDER_UPDATE_FAILED', 'NO_OPEN_SHIFT', 'REOPEN_SHIFT']);
export type BankDemoEvent = z.infer<typeof bankDemoEventSchema>;
