import { currentShiftSchema, type CurrentShift } from '../../orders/schemas/order.schema.ts';
import { simulateRequest } from '../../room-bookings/index.ts';
import {
  closedShiftSchema, closingPreviewSchema, latestClosedShiftSchema, openingPreviewSchema,
  type CloseShiftInput, type ClosedShift, type ClosingPreview, type LatestClosedShift, type OpenShiftInput, type OpeningPreview,
} from '../schemas/shift.schema.ts';

// Cashier shift endpoints (proposed contract in docs/refunds-and-shifts.md, permission
// `sales.manage`). Backed by the shared fixture until the backend exists; replace each body with a
// `staffRequest` call. `GET /cashier-shifts/current` stays with the orders feature, which gates on it.

/** GET /cashier-shifts/opening-preview */
export async function getOpeningPreview(signal?: AbortSignal): Promise<OpeningPreview> {
  return openingPreviewSchema.parse(await simulateRequest((backend) => backend.getOpeningPreview(), signal));
}

/** POST /cashier-shifts (S3, S4) */
export async function openShift(body: OpenShiftInput, signal?: AbortSignal): Promise<CurrentShift> {
  return currentShiftSchema.parse(await simulateRequest((backend) => backend.openShift(body), signal));
}

/** GET /cashier-shifts/current/closing-preview (S5–S7) */
export async function getClosingPreview(signal?: AbortSignal): Promise<ClosingPreview> {
  return closingPreviewSchema.parse(await simulateRequest((backend) => backend.getClosingPreview(), signal));
}

/** POST /cashier-shifts/:id/closure (S8–S11) */
export async function closeShift(shiftId: number, body: CloseShiftInput, signal?: AbortSignal): Promise<ClosedShift> {
  return closedShiftSchema.parse(await simulateRequest((backend) => backend.closeShift(shiftId, body), signal));
}

/** GET /cashier-shifts/latest-closed (BH12) */
export async function getLatestClosedShift(signal?: AbortSignal): Promise<LatestClosedShift> {
  return latestClosedShiftSchema.parse(await simulateRequest((backend) => backend.getLatestClosedShift(), signal));
}
