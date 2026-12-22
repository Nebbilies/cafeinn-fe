import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { queryString } from '../../../shared/api/query-string.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { liveCashInputSchema, liveCashResultSchema, livePaymentSourcesSchema, liveQrIntentSchema, type LiveCashInput } from '../schemas/payment-live.schema.ts';

export async function readLivePaymentSources(orderId: number, transactionId?: number, signal?: AbortSignal) {
  const path = `/orders/${orderId}/payment-sources${queryString({ transactionId })}`;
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
