import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { livePreparationEnabled, publicEnvironment } from '../../../shared/config/env.ts';
import { simulateRequest } from '../../room-bookings/index.ts';
import {
  preparationOrderSchema, preparationQueueSchema, prepareResultSchema,
  type FixturePrepareRequest, type PreparationCriteria, type PreparationOrder, type PreparationQueue, type PrepareResult,
} from '../schemas/preparation.schema.ts';

export { livePreparationEnabled };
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
export async function prepareItems(orderId: number, body: FixturePrepareRequest): Promise<PrepareResult> {
  if (!livePreparationEnabled) {
    return prepareResultSchema.parse(await simulateRequest((backend) => backend.prepareItems(orderId, body)));
  }
  const payload = 'all' in body ? { operationId: body.operationId, all: true } : body;
  const result = await requestStaffJson(`${endpoint}/${orderId}/prepare`, 'POST', payload);
  return prepareResultSchema.parse(result);
}
