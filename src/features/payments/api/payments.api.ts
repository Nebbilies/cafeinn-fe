import { simulateRequest } from '../../room-bookings/index.ts';
import {
  orderReceiptSchema, paymentDetailSchema, paymentResultSchema, paymentSummarySchema, qrResultSchema, receiptResultSchema,
  type BankDemoEvent, type PaymentDetail, type PaymentResult, type PaymentSummary, type QrResult, type Receipt, type ReceiptChannel,
  type ReceiptResult,
} from '../schemas/payment.schema.ts';

// Payment and receipt endpoints (proposed contract in docs/payment-and-receipts.md, permission
// `sales.manage`). Backed by the shared fixture until the backend exists; replace each body with a
// `staffRequest` call.

/** True while these functions call the fixture: only then does BH05 show the bank demo menu (D9). */
export const paymentDemoEnabled = true;

/** GET /orders/:id/payment */
export async function getPaymentSummary(orderId: number, signal?: AbortSignal): Promise<PaymentSummary> {
  return paymentSummarySchema.parse(await simulateRequest((backend) => backend.getPaymentSummary(orderId), signal));
}

/** POST /orders/:id/payments/cash (P4–P7) */
export async function payCash(orderId: number, body: { expectedAmount: number; cashReceived: number; requestId: string }, signal?: AbortSignal): Promise<PaymentResult> {
  return paymentResultSchema.parse(await simulateRequest((backend) => backend.payCash(orderId, body), signal));
}

/** POST /orders/:id/payments/qr (P8) */
export async function requestQr(orderId: number, body: { expectedAmount: number; requestId: string }, signal?: AbortSignal): Promise<QrResult> {
  return qrResultSchema.parse(await simulateRequest((backend) => backend.requestQr(orderId, body), signal));
}

/** GET /payments/:id (P11 polling, BH05Reconcile) */
export async function getPayment(paymentId: number, signal?: AbortSignal): Promise<PaymentDetail> {
  return paymentDetailSchema.parse(await simulateRequest((backend) => backend.getPayment(paymentId), signal));
}

/** POST /payments/:id/cancel (P12) */
export async function cancelPayment(paymentId: number, body: { requestId: string }, signal?: AbortSignal): Promise<PaymentResult> {
  return paymentResultSchema.parse(await simulateRequest((backend) => backend.cancelPayment(paymentId, body), signal));
}

/** POST /payments/:id/recheck (P15) */
export async function recheckPayment(paymentId: number, body: { requestId: string }, signal?: AbortSignal): Promise<PaymentResult> {
  return paymentResultSchema.parse(await simulateRequest((backend) => backend.recheckPayment(paymentId, body), signal));
}

/** POST /payments/:id/receipt (R1–R6) */
export async function issueReceipt(paymentId: number, body: { channel: ReceiptChannel; email?: string; requestId: string }, signal?: AbortSignal): Promise<ReceiptResult> {
  return receiptResultSchema.parse(await simulateRequest((backend) => backend.issueReceipt(paymentId, body), signal));
}

/** GET /orders/:id/receipt: reading never issues (R2). */
export async function getOrderReceipt(orderId: number, signal?: AbortSignal): Promise<Receipt | null> {
  return orderReceiptSchema.parse(await simulateRequest((backend) => backend.getOrderReceipt(orderId), signal));
}

/** Fixture only (D9): delivers a simulated bank webhook for the order's latest QR request. */
export async function simulateBankEvent(orderId: number, event: BankDemoEvent, signal?: AbortSignal): Promise<void> {
  await simulateRequest((backend) => { backend.simulateBankEvent(orderId, event); }, signal);
}
