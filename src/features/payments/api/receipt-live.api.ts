import { staffRequest } from '../../auth/api/auth.api.ts';
import { liveReceiptSchema, receiptDeliverySchema } from '../schemas/receipt-live.schema.ts';

export type ReceiptTarget = { transactionId: number; orderId: number; rentalId?: number };
export type ReceiptCollection = { transactionId: number; rentalIds?: readonly number[] };
type Delivery = { channel: 'PRINT'; copyKind?: 'COPY' } | { channel: 'EMAIL'; recipient: string; copyKind?: 'COPY' };

export function receiptCanIssue(target: ReceiptTarget, collection: ReceiptCollection | undefined) {
  return collection?.transactionId === target.transactionId
    && (target.rentalId === undefined || collection.rentalIds?.includes(target.rentalId) === true);
}

export function receiptMatchesTarget(receipt: ReturnType<typeof liveReceiptSchema.parse>, target: ReceiptTarget) {
  const { items, surcharges, roomCharges } = receipt.groups;
  return receipt.transactionId === target.transactionId
    && [...items, ...surcharges, ...roomCharges].some((line) => line.orderId === target.orderId)
    && (target.rentalId === undefined || roomCharges.some((line) => line.orderId === target.orderId && line.roomRentalId === target.rentalId));
}

export async function requestLiveReceipt(target: ReceiptTarget, method: 'GET' | 'POST', signal?: AbortSignal) {
  const result = liveReceiptSchema.parse(await staffRequest(`/payments/${target.transactionId}/receipt`, method, undefined, signal));
  if (!receiptMatchesTarget(result, target)) throw new Error('Receipt target mismatch');
  return result;
}

export async function deliverLiveReceipt(target: ReceiptTarget, receiptId: number, body: Delivery) {
  const result = receiptDeliverySchema.parse(await staffRequest(`/payments/${target.transactionId}/receipt/deliver`, 'POST', body));
  if (!receiptMatchesTarget(result.receipt, target) || result.transactionId !== target.transactionId
    || result.receiptId !== receiptId || result.receipt.receiptId !== receiptId || result.channel !== body.channel
    || result.status !== (body.channel === 'PRINT' ? 'READY_TO_PRINT' : 'DELIVERED')) throw new Error('Receipt delivery mismatch');
  return result;
}
