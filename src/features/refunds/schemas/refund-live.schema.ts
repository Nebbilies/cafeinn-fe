import { z } from 'zod';

const id = z.int().positive();
const money = z.int().nonnegative();
const time = z.iso.datetime();
const employee = z.object({ id, fullName: z.string() }).nullable();
const method = z.enum(['CASH', 'BANK_TRANSFER']);
const transactionStatus = z.enum(['PENDING', 'SUCCEEDED', 'RECONCILIATION_REQUIRED', 'RETURNED']);
const returnedItems = z.array(z.object({ orderItemId: id, quantity: id })).nullable();
export const refundStatus = z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMPLETED', 'FAILED']);
export const liveRefundSchema = z.object({
  id, allocationId: id, amount: money, reason: z.string(), status: refundStatus, returnedItems,
  targetSource: z.object({ kind: z.enum(['ORDER_ITEMS', 'EVENT_SURCHARGE', 'ROOM_RENTAL']),
    orderId: id.nullable(), orderCode: z.string().nullable(), eventSurchargeId: id.nullable(), roomRentalId: id.nullable() }),
  originalCollection: z.object({ transactionId: id, method, kind: z.enum(['COLLECTION', 'REFUND']), status: transactionStatus,
    transactionAmount: money, allocationAmount: money, bankReference: z.string().nullable(), collectedAt: time }),
  balance: z.object({ allocationAmount: money, completedRefundAmount: money, reservedRefundAmount: money, refundableAmount: money }),
  requestedBy: employee, reviewer: employee, approvalBasis: z.string().nullable(), approvedAt: time.nullable(),
  refundTransactionId: id.nullable(), createdAt: time, updatedAt: time,
});

export const liveRefundExecutionSchema = liveRefundSchema.extend({
  refundTransaction: z.object({ id, receivedInShiftId: id.nullable(), kind: z.literal('REFUND'), method,
    amount: money, status: transactionStatus, cashTendered: z.null(), bankReference: z.string().nullable(),
    transferContent: z.string().nullable(), targetOrderId: id.nullable(), reconciliationNote: z.string().nullable(),
    createdAt: time, updatedAt: time }),
  replayed: z.boolean(),
});
export const adjustmentSchema = z.object({
  id, source: z.enum(['EVENT_SURCHARGE', 'ROOM_RENTAL']), orderId: id, orderCode: z.string(),
  eventSurchargeId: id.nullable(), roomRentalId: id.nullable(), amount: money, collectedAmount: money,
  reductionAmount: id, reason: z.string(), status: z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED']),
  requestedById: id, requestedByName: z.string(), reviewerId: id.nullable(), reviewerName: z.string().nullable(),
  approvalBasis: z.string().nullable(), reviewedAt: time.nullable(), createdAt: time, updatedAt: time,
});
export const cancellationSchema = z.object({
  cancellation: z.object({ id, orderId: id, orderItemId: id, quantity: id, reason: z.string(), employeeId: id.nullable(), createdAt: time }),
  item: z.object({ id, orderId: id, menuItemId: id, quantity: money, preparedQuantity: money, cancelledQuantity: money,
    remainingQuantity: money, unitPrice: money, lineTotal: money }),
  order: z.object({ orderId: id, status: z.enum(['OPEN', 'PAID', 'CANCELLED']), itemsAmount: money, surchargeAmount: money,
    roomCharge: money, totalAmount: money, paidAmount: money, refundedAmount: money, dueAmount: money }),
  refundRequests: z.array(z.object({ id, allocationId: id, amount: money, reason: z.string(), status: refundStatus,
    requestedById: id.nullable(), returnedItems, createdAt: time })),
  replayed: z.boolean(),
});
export const orderCancellationSchema = z.object({ orderId: id, status: z.literal('CANCELLED'), reason: z.string(), cancelledAt: time });
export function refundPage<T extends z.ZodType>(schema: T) {
  return z.object({ items: z.array(schema), pagination: z.object({ page: id, pageSize: id, totalItems: money, totalPages: money }) });
}
export type LiveRefund = z.infer<typeof liveRefundSchema>;
