import { z } from 'zod';

const shiftPreviewRevision = z.string().regex(/^[a-f0-9]{64}$/);
export const shiftCashMovementKind = z.enum(['CASH_IN', 'CASH_OUT']);
export const drawerInput = z.object({
  shiftId: z.int().positive(),
  requestId: z.uuid(),
  kind: shiftCashMovementKind,
  amount: z.int().min(1).max(4_294_967_295),
  reason: z.string().trim().min(1).max(255),
});
export type DrawerInput = z.infer<typeof drawerInput>;
export type OpenLiveShiftInput = { revision: string; openingCashAdjustment: number };
export type CloseLiveShiftInput = { revision: string; countedCash: number; explanation?: string };

const employeeSummary = z.object({ id: z.int(), fullName: z.string() });

const shiftCustodyFields = {
  id: z.int(),
  employeeId: z.int(),
  previousShiftId: z.int().nullable(),
  openedAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  openingCashAdjustment: z.int(),
  countedCash: z.int().nonnegative().nullable(),
};

export const shiftOutput = z.object({
  ...shiftCustodyFields,
  openingBalance: z.int().nonnegative(),
});

export const shiftCashMovementOutput = z.object({
  id: z.int(),
  shiftId: z.int(),
  kind: shiftCashMovementKind,
  amount: z.int().nonnegative(),
  reason: z.string(),
  employeeId: z.int(),
  createdAt: z.iso.datetime(),
});

const cashTotals = z.object({
  count: z.int().nonnegative(),
  total: z.int().nonnegative(),
});

const shiftCashTotalFields = {
  cashCollections: cashTotals,
  cashRefunds: cashTotals,
  bankTransferCollections: cashTotals,
  bankTransferRefunds: cashTotals,
  cashIn: cashTotals,
  cashOut: cashTotals,
};

export const shiftCashBreakdown = z.object({
  ...shiftCashTotalFields,
  cashReconciliationRequired: cashTotals,
  movements: z.array(shiftCashMovementOutput),
});

const pendingOrder = z.object({
  id: z.int(),
  sourceShiftId: z.int().nullable().optional(),
  serviceType: z.enum(['DINE_IN', 'STUDY_ROOM', 'TAKEAWAY']),
  status: z.enum(['OPEN', 'PAID']),
  remainingPrepUnits: z.int().nonnegative().nullable().default(null),
  totalAmount: z.int().nonnegative(),
  collectedAmount: z.int().nonnegative(),
  remainingAmount: z.int().nonnegative(),
  createdAt: z.iso.datetime(),
});

const pendingRoomRental = z.object({
  id: z.int(),
  sourceShiftId: z.int().nullable().optional(),
  roomId: z.int(),
  roomBookingId: z.int().nullable(),
  contactName: z.string().nullable(),
  checkedInAt: z.iso.datetime(),
  expectedCheckoutAt: z.iso.datetime(),
  totalAmount: z.int().nonnegative().nullable(),
  collectedAmount: z.int().nonnegative(),
  remainingAmount: z.int().nonnegative().nullable(),
});

const pendingRefundRequest = z.object({
  id: z.int(),
  sourceShiftId: z.int().nullable().optional(),
  allocationId: z.int(),
  status: z.enum(['PENDING_APPROVAL', 'APPROVED', 'FAILED']),
  amount: z.int().nonnegative(),
  reason: z.string(),
  createdAt: z.iso.datetime(),
});

const pendingReconciliationTransaction = z.object({
  id: z.int(),
  sourceShiftId: z.int().nullable().optional(),
  receivedInShiftId: z.int().nullable(),
  kind: z.enum(['COLLECTION', 'REFUND']),
  method: z.enum(['CASH', 'BANK_TRANSFER']),
  amount: z.int().nonnegative(),
  status: z.literal('RECONCILIATION_REQUIRED'),
  createdAt: z.iso.datetime(),
});

/**
 * Unresolved work captured by a close and shown to the next cashier. The exact
 * same shape is persisted inside `SHIFT_CLOSED.details.handover`.
 */
export const pendingHandover = z.object({
  orders: z.array(pendingOrder),
  roomRentals: z.array(pendingRoomRental),
  refundRequests: z.array(pendingRefundRequest),
  reconciliationTransactions: z.array(pendingReconciliationTransaction),
  pendingQrTransactions: z.array(pendingReconciliationTransaction.extend({
    status: z.literal('PENDING'),
    kind: z.literal('COLLECTION'),
    method: z.literal('BANK_TRANSFER'),
  })).default([]),
});

export const acceptedHandover = z.object({
  sourceShiftId: z.int().nullable(),
  receivingShiftId: z.int(),
  work: pendingHandover,
});

/**
 * Full reconciliation for one shift. Live totals and drawer movements come from
 * the persisted ledger; a closed shift reports the expected cash and the
 * handover preserved by its `SHIFT_CLOSED` audit row.
 */
export const shiftDetailOutput = z.object({
  shift: shiftOutput,
  employee: employeeSummary,
  closedByEmployeeId: z.int().nullable(),
  closedByEmployee: employeeSummary.nullable(),
  expectedCash: z.int(),
  countedCash: z.int().nonnegative().nullable(),
  difference: z.int().nullable(),
  explanation: z.string().nullable(),
  cash: shiftCashBreakdown.extend({ cashReconciliationRequired: cashTotals.nullable() }),
  handover: pendingHandover.nullable(),
});

export const currentShiftOutput = z.object({
  revision: shiftPreviewRevision,
  shift: shiftOutput,
  expectedCash: z.int(),
  cash: shiftCashBreakdown,
  pendingHandover,
});

export const closedShiftSummary = z.object(shiftCustodyFields);

export const handoverPreviewOutput = z.object({
  revision: shiftPreviewRevision.nullable(),
  shiftOpen: z.boolean(),
  currentShift: shiftOutput.nullable(),
  previousClosedShift: closedShiftSummary.nullable(),
  previousCountedCash: z.int().nonnegative(),
  previousReconciliation: shiftDetailOutput.nullable(),
  acceptedHandover: acceptedHandover.nullable(),
  preservedHandover: pendingHandover.nullable(),
  pendingHandover,
});

export const shiftCloseOutput = z.object({
  shift: shiftOutput,
  expectedCash: z.int(),
  countedCash: z.int().nonnegative(),
  difference: z.int(),
  explanation: z.string().nullable(),
  handover: pendingHandover,
});

export const previewChange = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('OPEN'), preview: handoverPreviewOutput }),
  z.object({ operation: z.literal('CLOSE'), preview: currentShiftOutput }),
]);
export type ShiftWork = z.infer<typeof pendingHandover>;
export type CurrentLiveShift = z.infer<typeof currentShiftOutput>;
export type HandoverPreview = z.infer<typeof handoverPreviewOutput>;
export type LiveCloseResult = z.infer<typeof shiftCloseOutput>;
