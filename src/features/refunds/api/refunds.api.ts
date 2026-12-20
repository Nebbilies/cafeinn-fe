import { simulateRequest } from '../../room-bookings/index.ts';
import {
  refundRequestPageSchema, refundRequestSchema, refundSourcesSchema, unresolvedCollectionPageSchema,
  type CreateRefundInput, type DecideRefundInput, type ExecuteRefundInput, type RefundListCriteria, type RefundRequest, type RefundRequestPage,
  type RefundResultInput, type RefundSources, type UnresolvedCollectionPage, type UnresolvedCriteria,
} from '../schemas/refund.schema.ts';

// Refund endpoints (proposed contract in docs/refunds-and-shifts.md, "API and DTO"). BL-062 runs on
// the shared fixture (D33): no HTTP call is made. Replace each body with a `staffRequest` call to
// the path in its comment when the backend exists. Every answer is parsed at this boundary.

/** GET /orders/:id/refund-sources (F2, F5): requires `refunds.request`. */
export async function getRefundSources(orderId: number, signal?: AbortSignal): Promise<RefundSources> {
  return refundSourcesSchema.parse(await simulateRequest((backend) => backend.getRefundSources(orderId), signal));
}

/** GET /payments?status=NEEDS_RECONCILIATION&page&pageSize: the *Cần đối soát* list (F20). */
export async function getUnresolvedCollections(criteria: UnresolvedCriteria, signal?: AbortSignal): Promise<UnresolvedCollectionPage> {
  return unresolvedCollectionPageSchema.parse(await simulateRequest((backend) => backend.getUnresolvedCollections(criteria), signal));
}

/** GET /refund-requests?scope&status&search&page&pageSize: AD05 (`approve`) or the sales list (`sales`). */
export async function getRefundRequests(criteria: RefundListCriteria, signal?: AbortSignal): Promise<RefundRequestPage> {
  return refundRequestPageSchema.parse(await simulateRequest((backend) => backend.getRefundRequests(criteria), signal));
}

/** GET /refund-requests/:id */
export async function getRefundRequest(id: number, signal?: AbortSignal): Promise<RefundRequest> {
  return refundRequestSchema.parse(await simulateRequest((backend) => backend.getRefundRequest(id), signal));
}

/** POST /refund-requests (F1–F5, F20): no shift needed. */
export async function createRefund(body: CreateRefundInput, signal?: AbortSignal): Promise<RefundRequest> {
  return refundRequestSchema.parse(await simulateRequest((backend) => backend.createRefundRequest(body), signal));
}

/** POST /refund-requests/:id/approve (F6–F8): moves no money. */
export async function approveRefund(id: number, body: DecideRefundInput, signal?: AbortSignal): Promise<RefundRequest> {
  return refundRequestSchema.parse(await simulateRequest((backend) => backend.approveRefund(id, body), signal));
}

/** POST /refund-requests/:id/reject (F7): only a request waiting for approval. */
export async function rejectRefund(id: number, body: DecideRefundInput, signal?: AbortSignal): Promise<RefundRequest> {
  return refundRequestSchema.parse(await simulateRequest((backend) => backend.rejectRefund(id, body), signal));
}

/** POST /refund-requests/:id/withdraw (F18, D34): an approved or refused request without a pending refund. */
export async function withdrawRefund(id: number, body: DecideRefundInput, signal?: AbortSignal): Promise<RefundRequest> {
  return refundRequestSchema.parse(await simulateRequest((backend) => backend.withdrawRefund(id, body), signal));
}

/** POST /refund-requests/:id/execute (F9–F11, F15, F21): needs an open shift. */
export async function executeRefund(id: number, body: ExecuteRefundInput, signal?: AbortSignal): Promise<RefundRequest> {
  return refundRequestSchema.parse(await simulateRequest((backend) => backend.executeRefund(id, body), signal));
}

/** POST /refund-requests/:id/result (F12–F14): the bank's answer to a transfer; no shift needed. */
export async function recordRefundResult(id: number, body: RefundResultInput, signal?: AbortSignal): Promise<RefundRequest> {
  return refundRequestSchema.parse(await simulateRequest((backend) => backend.recordRefundResult(id, body), signal));
}
