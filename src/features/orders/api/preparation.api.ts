import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { simulateRequest } from '../../room-bookings/index.ts';
import {
  preparationOrderSchema, preparationQueueSchema, prepareResultSchema,
  type PreparationCriteria, type PreparationOrder, type PreparationQueue, type PrepareRequest, type PrepareResult,
} from '../schemas/preparation.schema.ts';

export const livePreparationEnabled = process.env.NEXT_PUBLIC_LIVE_PREPARATION === 'true';
const endpoint = `${publicEnvironment.apiBaseUrl}/preparation-queue`;

/** GET /preparation-queue?tab&search&serviceType */
export async function getPreparationQueue(criteria: PreparationCriteria, signal?: AbortSignal): Promise<PreparationQueue> {
  if (!livePreparationEnabled) {
    return preparationQueueSchema.parse(await simulateRequest((backend) => backend.getPreparationQueue(criteria), signal));
  }
  const query = new URLSearchParams({ tab: criteria.tab, page: String(criteria.page ?? 1), pageSize: String(criteria.pageSize ?? 10) });
  if (criteria.search.trim()) query.set('search', criteria.search.trim());
  if (criteria.serviceType) query.set('serviceType', criteria.serviceType);
  return preparationQueueSchema.required({ pagination: true }).parse(await requestStaffJson(`${endpoint}?${query}`, 'GET', undefined, signal));
}

/** GET /preparation-queue/:orderId */
export async function getPreparationOrder(orderId: number, signal?: AbortSignal): Promise<PreparationOrder> {
  if (!livePreparationEnabled) {
    return preparationOrderSchema.parse(await simulateRequest((backend) => backend.getPreparationOrder(orderId), signal));
  }
  return preparationOrderSchema.required({ serverTime: true }).parse(await requestStaffJson(`${endpoint}/${orderId}`, 'GET', undefined, signal));
}

/** POST /preparation-queue/:orderId/prepare (idempotent by operation id) */
export async function prepareItems(orderId: number, body: PrepareRequest): Promise<PrepareResult> {
  const result: unknown = livePreparationEnabled
    ? await requestStaffJson(`${endpoint}/${orderId}/prepare`, 'POST', body)
    : await simulateRequest((backend) => backend.prepareItems(orderId, body));
  return prepareResultSchema.parse(result);
}
