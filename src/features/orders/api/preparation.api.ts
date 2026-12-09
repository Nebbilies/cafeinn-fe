import { simulateRequest } from '../../room-bookings/index.ts';
import {
  preparationOrderSchema, preparationQueueSchema, prepareResultSchema,
  type PreparationCriteria, type PreparationOrder, type PreparationQueue, type PrepareRequest, type PrepareResult,
} from '../schemas/preparation.schema.ts';

// Preparation endpoints (BL-059, permission `sales.manage`, no shift needed: D11). Backed by the
// shared fixture until the backend exists.

/** GET /preparation-queue?tab&search&serviceType */
export async function getPreparationQueue(criteria: PreparationCriteria, signal?: AbortSignal): Promise<PreparationQueue> {
  return preparationQueueSchema.parse(await simulateRequest((backend) => backend.getPreparationQueue(criteria), signal));
}

/** GET /preparation-queue/:orderId */
export async function getPreparationOrder(orderId: number, signal?: AbortSignal): Promise<PreparationOrder> {
  return preparationOrderSchema.parse(await simulateRequest((backend) => backend.getPreparationOrder(orderId), signal));
}

/** POST /preparation-queue/:orderId/prepare (idempotent by operation id) */
export async function prepareItems(orderId: number, body: PrepareRequest): Promise<PrepareResult> {
  return prepareResultSchema.parse(await simulateRequest((backend) => backend.prepareItems(orderId, body)));
}
