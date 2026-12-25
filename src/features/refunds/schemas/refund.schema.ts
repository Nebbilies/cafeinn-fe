import { z } from 'zod';
import { paginationSchema } from '../../../shared/api/pagination.schema.ts';
import { paymentMethodSchema, paymentSchema, reconciliationReasonSchema } from '../../payments/schemas/payment.schema.ts';

// Refund DTOs follow the proposed contract in docs/refunds-and-shifts.md ("API and DTO"). API
// functions parse responses with them, so a contract drift fails at the boundary.

const isoInstant = z.iso.datetime({ offset: true });
const money = z.number().int().nonnegative();
const id = z.number().int();
const codeRef = z.object({ id, code: z.string() });
const person = z.object({ id, name: z.string() });

export const refundStatusSchema = z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMPLETED', 'FAILED']);
export const refundSourceKindSchema = z.enum(['ITEMS', 'SURCHARGE', 'ROOM_CHARGE']);
export const refundActionSchema = z.enum(['APPROVE', 'REJECT', 'WITHDRAW', 'EXECUTE', 'RECORD_RESULT']);
/** The list filter: "Chờ xử lý" (`PROCESSING`) is derived, so `APPROVED` means approved and not processing. */
export const refundFilterSchema = z.enum(['ALL', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED']);
/** `approve`: AD05 for approvers; `sales`: the sales-side list, which puts requests needing action first (D32). */
export const refundScopeSchema = z.enum(['approve', 'sales']);

const refundableItemSchema = z.object({
  orderItemId: id,
  name: z.string(),
  unitPrice: money,
  /** Prepared units not yet in a held or completed request. */
  preparedAvailable: z.number().int().nonnegative(),
  /** Unprepared units not yet in a held or completed request; they leave the queue while held (F19). */
  unpreparedAvailable: z.number().int().nonnegative(),
});

/** One allocation of the order's confirmed collection (F2, F5): what was collected and what is left. */
export const refundSourceSchema = z.object({
  allocationId: id,
  paymentId: id,
  kind: refundSourceKindSchema,
  label: z.string(),
  collected: money,
  refunded: money,
  held: money,
  refundable: money,
  /** ITEMS only; empty for a surcharge or a room charge. */
  items: z.array(refundableItemSchema),
}).refine((source) => source.refunded + source.held + source.refundable === source.collected, { message: 'Inconsistent source amounts' });

export const refundSourcesSchema = z.object({ order: codeRef, sources: z.array(refundSourceSchema) });

export const refundItemSchema = z.object({
  orderItemId: id,
  preparedQuantity: z.number().int().nonnegative(),
  unpreparedQuantity: z.number().int().nonnegative(),
});

export const refundRequestSchema = z.object({
  id,
  code: z.string(),
  status: refundStatusSchema,
  /** "Chờ xử lý": an approved request with a refund waiting for its result, or `FAILED` (D20). */
  processing: z.boolean(),
  order: codeRef.nullable(),
  payment: codeRef.extend({ method: paymentMethodSchema, amount: money, shift: codeRef }),
  source: z.object({ kind: z.enum([...refundSourceKindSchema.options, 'COLLECTION']), label: z.string() }),
  amount: z.number().int().positive(),
  /** The source's amounts now (F2), for AD05: an allocation's, or the collection's for an F20 request. */
  sourceAmounts: z.object({ collected: money, refunded: money, held: money, refundable: money }),
  items: z.array(refundItemSchema.extend({ name: z.string() })),
  reason: z.string(),
  requestedBy: person,
  requestedAt: isoInstant,
  decision: z.object({ by: person, basis: z.string(), at: isoInstant }).nullable(),
  refund: z.object({
    id,
    code: z.string(),
    method: paymentMethodSchema,
    status: z.enum(['PENDING', 'SUCCEEDED']),
    shift: codeRef,
    startedAt: isoInstant,
    completedAt: isoInstant.nullable(),
    bankReference: z.string().nullable(),
  }).nullable(),
  allowedActions: z.array(refundActionSchema),
}).refine(
  (request) => request.processing === (request.status === 'FAILED' || (request.status === 'APPROVED' && request.refund?.status === 'PENDING')),
  { message: 'Inconsistent processing flag' },
);

export const refundRequestPageSchema = z.object({ items: z.array(refundRequestSchema), pagination: paginationSchema });

/** A collection in *Cần đối soát* that BL-060 could not settle, with or without an order (F20). */
export const unresolvedCollectionSchema = z.object({
  payment: paymentSchema,
  order: codeRef.nullable(),
  reason: reconciliationReasonSchema,
  /** The reason cannot be rechecked and no request holds the collection: "Đề nghị hoàn" is offered. */
  refundable: z.boolean(),
});

export const unresolvedCollectionPageSchema = z.object({ items: z.array(unresolvedCollectionSchema), pagination: paginationSchema });

export type RefundStatus = z.infer<typeof refundStatusSchema>;
export type RefundSourceKind = z.infer<typeof refundSourceKindSchema>;
export type RefundAction = z.infer<typeof refundActionSchema>;
export type RefundFilter = z.infer<typeof refundFilterSchema>;
export type RefundScope = z.infer<typeof refundScopeSchema>;
export type RefundSource = z.infer<typeof refundSourceSchema>;
export type RefundSources = z.infer<typeof refundSourcesSchema>;
export type RefundItem = z.infer<typeof refundItemSchema>;
export type RefundRequest = z.infer<typeof refundRequestSchema>;
export type RefundRequestPage = z.infer<typeof refundRequestPageSchema>;
export type UnresolvedCollection = z.infer<typeof unresolvedCollectionSchema>;
export type UnresolvedCollectionPage = z.infer<typeof unresolvedCollectionPageSchema>;

/** Request types (not parsed: the client builds them). */
export type RefundTarget = { kind: 'ALLOCATION'; allocationId: number } | { kind: 'COLLECTION'; paymentId: number };
export type CreateRefundInput = {
  target: RefundTarget;
  amount: number;
  /** Empty for a money-only adjustment ("Số tiền khác") and for a COLLECTION target. */
  items: RefundItem[];
  reason: string;
  requestId: string;
};
export type DecideRefundInput = { basis: string; requestId: string };
export type ExecuteRefundInput = { method: z.infer<typeof paymentMethodSchema>; requestId: string };
export type RefundResultInput = { requestId: string } & (
  | { outcome: 'SUCCEEDED'; bankReference: string }
  | { outcome: 'REFUSED' }
  | { outcome: 'UNKNOWN' }
);
export type RefundListCriteria = { scope: RefundScope; status: RefundFilter; search: string; page: number; pageSize: number };
export type UnresolvedCriteria = { page: number; pageSize: number };
