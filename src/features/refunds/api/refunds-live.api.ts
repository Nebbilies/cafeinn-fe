import { staffRequest } from '../../auth/api/auth.api.ts';
import { adjustmentSchema, cancellationSchema, liveRefundExecutionSchema, liveRefundSchema, orderCancellationSchema,
  refundPage, refundStatus } from '../schemas/refund-live.schema.ts';

export async function listLiveRefunds(page: number, status: string, signal: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), pageSize: '10' });
  if (refundStatus.safeParse(status).success) params.set('status', status);
  return refundPage(liveRefundSchema).parse(await staffRequest('/refunds?' + params, 'GET', undefined, signal));
}

export async function readLiveRefund(id: number, signal: AbortSignal) {
  const refund = liveRefundSchema.parse(await staffRequest(`/refunds/${id}`, 'GET', undefined, signal));
  if (refund.id !== id) throw new Error('Refund target mismatch');
  return refund;
}

export async function executeLiveBankRefund(id: number, requestKey: string, linkedId?: number) {
  const result = liveRefundExecutionSchema.parse(await staffRequest(`/refunds/${id}/execute`, 'POST', { requestKey }));
  if (result.id !== id || result.refundTransaction.method !== 'BANK_TRANSFER' || result.refundTransactionId !== result.refundTransaction.id
    || (linkedId !== undefined && (result.refundTransaction.id !== linkedId || !result.replayed))) throw new Error('Refund target mismatch');
  return result;
}

type Reconciliation = { outcome: 'SUCCEEDED'; bankReference: string } | { outcome: 'FAILED'; reason: string };
export async function reconcileLiveRefund(id: number, input: Reconciliation, linkedId: number) {
  const result = liveRefundExecutionSchema.parse(await staffRequest(`/refunds/${id}/reconcile`, 'POST', input));
  if (result.id !== id || result.refundTransaction.method !== 'BANK_TRANSFER'
    || result.refundTransactionId !== linkedId || result.refundTransaction.id !== linkedId) throw new Error('Refund target mismatch');
  return result;
}

export async function listLiveAdjustments(page: number, signal: AbortSignal) {
  return refundPage(adjustmentSchema).parse(await staffRequest(`/charge-adjustments?page=${page}&pageSize=10`, 'GET', undefined, signal));
}

export async function readLiveAdjustment(id: number, signal: AbortSignal) {
  const result = adjustmentSchema.parse(await staffRequest(`/charge-adjustments/${id}`, 'GET', undefined, signal));
  if (result.id !== id) throw new Error('Adjustment target mismatch');
  return result;
}

export async function decideLiveAdjustment(id: number, decision: 'approve' | 'reject', approvalBasis: string) {
  const result = adjustmentSchema.parse(await staffRequest(`/charge-adjustments/${id}/${decision}`, 'POST', { approvalBasis }));
  if (result.id !== id) throw new Error('Adjustment target mismatch');
  return result;
}

export async function createLiveAdjustment(source: { roomRentalId: number } | { eventSurchargeId: number },
  reductionAmount: number, reason: string, requestKey: string) {
  return adjustmentSchema.extend({ replayed: cancellationSchema.shape.replayed }).parse(await staffRequest('/charge-adjustments',
    'POST', { ...source, reductionAmount, reason, requestKey }));
}

export async function cancelLiveOrder(orderId: number, reason: string) {
  const result = orderCancellationSchema.parse(await staffRequest(`/orders/${orderId}/cancel`, 'POST', { reason }));
  if (result.orderId !== orderId) throw new Error('Cancellation target mismatch');
  return result;
}

export async function cancelLiveItem(orderId: number, itemId: number, quantity: number, reason: string, requestKey: string) {
  const result = cancellationSchema.parse(await staffRequest(`/orders/${orderId}/items/${itemId}/cancellations`, 'POST',
    { quantity, reason, requestKey }));
  if (result.cancellation.orderId !== orderId || result.cancellation.orderItemId !== itemId
    || result.cancellation.quantity !== quantity || result.order.orderId !== orderId) throw new Error('Cancellation target mismatch');
  return result;
}
