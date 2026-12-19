import { z } from 'zod';

// Cashier shift DTOs follow the proposed contract in docs/refunds-and-shifts.md. API functions parse
// responses with them, so a contract drift fails at the boundary.

const isoInstant = z.iso.datetime({ offset: true });
const money = z.number().int().nonnegative();
const id = z.number().int();

export const backlogKindSchema = z.enum(['ORDER', 'RENTAL', 'PAYMENT', 'REFUND']);

const backlogFields = z.object({
  /** "ORDER:12"; the close request sends back the keys the user confirmed (S8). */
  key: z.string(),
  code: z.string(),
  /** "B01", "P02 · Phòng Lá"; null for takeaway and for money without an order. */
  location: z.string().nullable(),
  /** The linked order; null when the entry has none. */
  order: z.object({ id, code: z.string() }).nullable(),
  paid: money,
  due: money,
  pendingUnits: z.number().int().nonnegative(),
  targetId: id,
});

/** One unfinished item handed to the next shift (S7). `state` is the entry's own kind of state. */
export const backlogEntrySchema = z.discriminatedUnion('kind', [
  backlogFields.extend({ kind: z.literal('ORDER'), state: z.enum(['UNPAID', 'AWAITING_BANK', 'NEEDS_RECONCILIATION', 'PAID']) }),
  backlogFields.extend({ kind: z.literal('RENTAL'), state: z.enum(['IN_USE', 'CHECKED_OUT']) }),
  backlogFields.extend({
    kind: z.literal('PAYMENT'),
    state: z.enum(['PENDING', 'ORDER_UPDATE_FAILED', 'AMOUNT_MISMATCH', 'REFERENCE_MISMATCH', 'SOURCE_INVALID', 'LATE_PAYMENT', 'NO_OPEN_SHIFT']),
  }),
  backlogFields.extend({ kind: z.literal('REFUND'), state: z.enum(['PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'FAILED']) }),
]);

/** The drawer of one shift (S5, S6). Transfers are shown but never counted in `expected`. */
export const shiftCashSchema = z.object({
  opening: money,
  cashCollected: money,
  /** Already part of `cashCollected`. */
  cashInReconciliation: money,
  cashRefunded: money,
  expected: money,
  transferCollected: money,
  transferRefunded: money,
  collectionCount: z.number().int().nonnegative(),
});

const shiftRef = z.object({ id, code: z.string() });

export const openingPreviewSchema = z.object({
  /** The latest closed shift; null for the first shift. */
  previous: shiftRef.extend({ employeeName: z.string(), closedAt: isoInstant }).nullable(),
  handoverCash: money,
  backlog: z.array(backlogEntrySchema),
});

export const closingPreviewSchema = z.object({
  shift: shiftRef.extend({ employeeName: z.string(), openedAt: isoInstant }),
  cash: shiftCashSchema,
  backlog: z.array(backlogEntrySchema),
});

export const closedShiftSchema = shiftRef.extend({
  employeeName: z.string(),
  openedAt: isoInstant,
  closedAt: isoInstant,
  cash: shiftCashSchema,
  countedCash: money,
  /** Counted − expected; negative when cash is missing. */
  difference: z.number().int(),
  explanation: z.string().nullable(),
  backlog: z.array(backlogEntrySchema),
});

export const latestClosedShiftSchema = z.object({ shift: closedShiftSchema.nullable() });

export type BacklogEntry = z.infer<typeof backlogEntrySchema>;
export type BacklogKind = z.infer<typeof backlogKindSchema>;
export type ShiftCash = z.infer<typeof shiftCashSchema>;
export type OpeningPreview = z.infer<typeof openingPreviewSchema>;
export type ClosingPreview = z.infer<typeof closingPreviewSchema>;
export type ClosedShift = z.infer<typeof closedShiftSchema>;
export type LatestClosedShift = z.infer<typeof latestClosedShiftSchema>;

/** Request types (not parsed: the client builds them). */
export type OpenShiftInput = { previousShiftId: number | null; topUp: number; requestId: string };
export type CloseShiftInput = {
  countedCash: number;
  explanation: string | null;
  /** What the form showed (S10). */
  expectedCash: number;
  /** What the user confirmed (S8). */
  backlogKeys: string[];
  requestId: string;
};
