import {
  checkoutPreviewSchema, moveOptionsSchema, moveResultSchema, roomRentalSchema,
  type CheckoutPreview, type MoveOptions, type MoveResult, type RoomRental,
} from '../schemas/room-rental.schema.ts';
import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { liveRoomsEnabled, publicEnvironment } from '../../../shared/config/env.ts';
import { simulateRequest } from './fixture-backend.ts';
import type { RentalChangeReason, WalkInInput } from './room-rental-store.ts';
import { fromLiveMoveResult, fromLiveRental } from './room-rentals.adapter.ts';

const base = publicEnvironment.apiBaseUrl;

// Rental endpoints (docs/study-room-check-in-out.md, permission `sales.manage`). With NEXT_PUBLIC_LIVE_ROOMS on
// each one calls the path in its comment with the staff session, and rentals pass through the adapter (N4);
// otherwise it runs on the fixture store. Backend bodies are strict, so each call sends exactly its fields.

/** D23: the reason is trimmed and left out when empty, in both modes. */
export function withOptionalReason<Body extends object>(body: Body & RentalChangeReason): Body & RentalChangeReason {
  const { reason, ...rest } = body;
  const trimmed = reason?.trim();
  return (trimmed ? { ...rest, reason: trimmed } : rest) as Body & RentalChangeReason;
}

/** GET /room-rentals/:id */
export async function getRoomRental(id: number, signal?: AbortSignal): Promise<RoomRental> {
  if (liveRoomsEnabled) return fromLiveRental(await requestStaffJson(`${base}/room-rentals/${id}`, 'GET', undefined, signal));
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.getRental(id), signal));
}

/** POST /bookings/:id/check-in { guestCount } (needs an open shift, D22) */
export async function checkInRoomBooking(bookingId: number, { guestCount }: { guestCount: number }): Promise<RoomRental> {
  if (liveRoomsEnabled) return fromLiveRental(await requestStaffJson(`${base}/bookings/${bookingId}/check-in`, 'POST', { guestCount }));
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.checkIn(bookingId, { guestCount })));
}

/** POST /room-rentals { roomId, expectedCheckoutAt, contactName, phone, guestCount } (walk-in; needs an open shift, D22) */
export async function walkInRoomRental({ roomId, expectedCheckoutAt, contactName, phone, guestCount }: WalkInInput): Promise<RoomRental> {
  const body = { roomId, expectedCheckoutAt, contactName, phone, guestCount };
  if (liveRoomsEnabled) return fromLiveRental(await requestStaffJson(`${base}/room-rentals`, 'POST', body));
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.walkIn(body)));
}

/** POST /room-rentals/:id/extend { expectedCheckoutAt, reason? } */
export async function extendRoomRental(id: number, { expectedCheckoutAt, reason }: RentalChangeReason & { expectedCheckoutAt: string }): Promise<RoomRental> {
  const sent = withOptionalReason({ expectedCheckoutAt, reason });
  if (liveRoomsEnabled) return fromLiveRental(await requestStaffJson(`${base}/room-rentals/${id}/extend`, 'POST', sent));
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.extendRental(id, sent)));
}

/** GET /room-rentals/:id/move-options */
export async function getMoveOptions(id: number, signal?: AbortSignal): Promise<MoveOptions> {
  const result: unknown = liveRoomsEnabled
    ? await requestStaffJson(`${base}/room-rentals/${id}/move-options`, 'GET', undefined, signal)
    : await simulateRequest((backend) => backend.moveOptions(id), signal);
  return moveOptionsSchema.parse(result);
}

/** POST /room-rentals/:id/move { roomId, reason? } */
export async function moveRoomRental(id: number, { roomId, reason }: RentalChangeReason & { roomId: number }): Promise<MoveResult> {
  const sent = withOptionalReason({ roomId, reason });
  if (liveRoomsEnabled) return fromLiveMoveResult(await requestStaffJson(`${base}/room-rentals/${id}/move`, 'POST', sent));
  return moveResultSchema.parse(await simulateRequest((backend) => backend.moveRental(id, sent)));
}

/** GET /room-rentals/:id/checkout-preview (informative only) */
export async function getCheckoutPreview(id: number, signal?: AbortSignal): Promise<CheckoutPreview> {
  const result: unknown = liveRoomsEnabled
    ? await requestStaffJson(`${base}/room-rentals/${id}/checkout-preview`, 'GET', undefined, signal)
    : await simulateRequest((backend) => backend.checkoutPreview(id), signal);
  return checkoutPreviewSchema.parse(result);
}

/** POST /room-rentals/:id/check-out, no body (replay-safe, R15) */
export async function checkOutRoomRental(id: number): Promise<RoomRental> {
  if (liveRoomsEnabled) return fromLiveRental(await requestStaffJson(`${base}/room-rentals/${id}/check-out`, 'POST'));
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.checkOut(id)));
}

/** POST /room-rentals/:id/ready, no body (replay-safe, D28) */
export async function confirmRoomReady(id: number): Promise<RoomRental> {
  if (liveRoomsEnabled) return fromLiveRental(await requestStaffJson(`${base}/room-rentals/${id}/ready`, 'POST'));
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.confirmReady(id)));
}
