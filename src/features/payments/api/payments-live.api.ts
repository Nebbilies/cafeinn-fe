import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { queryString } from '../../../shared/api/query-string.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { liveCashInputSchema, liveCashResultSchema, livePaymentSourcesSchema, liveQrIntentSchema, type LiveCashInput } from '../schemas/payment-live.schema.ts';
import { liveReconciliationListSchema, liveResolutionSchema, liveReturnSchema } from '../schemas/payment-live.schema.ts';

export async function readLivePaymentSources(
  orderId: number, transactionId?: number, signal?: AbortSignal, includeReceiptEvidence = false,
) {
  const path = `/orders/${orderId}/payment-sources${queryString({
    transactionId, includeReceiptEvidence: includeReceiptEvidence && transactionId !== undefined ? 'true' : undefined,
  })}`;
  return livePaymentSourcesSchema.parse(
    await requestStaffJson(publicEnvironment.apiBaseUrl + path, 'GET', undefined, signal),
  );
}

export async function collectLiveCash(orderId: number, body: LiveCashInput) {
  return liveCashResultSchema.parse(await requestStaffJson(
    `${publicEnvironment.apiBaseUrl}/orders/${orderId}/payments/cash`, 'POST', liveCashInputSchema.parse(body),
  ));
}

export async function createLiveQr(orderId: number, requestKey: string) {
  return liveQrIntentSchema.parse(await requestStaffJson(
    `${publicEnvironment.apiBaseUrl}/orders/${orderId}/payments/qr-intents`, 'POST', { requestKey },
  ));
}

export async function readLiveReconciliation(page: number, pageSize: number, signal?: AbortSignal) {
  return liveReconciliationListSchema.parse(await requestStaffJson(
    `${publicEnvironment.apiBaseUrl}/payments/reconciliation${queryString({ page, pageSize })}`, 'GET', undefined, signal,
  ));
}

export async function applyLiveReceipt(transactionId: number, reconciliationNote: string, allocations: LiveCashInput['allocations']) {
  return liveResolutionSchema.parse(await requestStaffJson(
    `${publicEnvironment.apiBaseUrl}/payments/${transactionId}/reconcile`, 'POST', { reconciliationNote, allocations },
  ));
}

export async function recordLiveReturn(transactionId: number, returnReference: string) {
  return liveReturnSchema.parse(await requestStaffJson(
    `${publicEnvironment.apiBaseUrl}/payments/${transactionId}/record-return`, 'POST', { returnReference },
  ));
}
