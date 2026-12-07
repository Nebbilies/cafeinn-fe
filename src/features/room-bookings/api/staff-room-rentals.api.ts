import {
  checkoutPreviewSchema, moveOptionsSchema, moveResultSchema, roomRentalSchema,
  type CheckoutPreview, type MoveOptions, type MoveResult, type RoomRental,
} from '../schemas/room-rental.schema.ts';
import { simulateRequest } from './fixture-backend.ts';
import type { WalkInInput } from './room-rental-store.ts';

// Rental endpoints (proposed contract in docs/study-room-check-in-out.md, permission
// `sales.manage`). Backed by the fixture store until the backend exists; replace each body with
// a `staffRequest` call.

/** GET /room-rentals/:id */
export async function getRoomRental(id: number, signal?: AbortSignal): Promise<RoomRental> {
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.getRental(id), signal));
}

/** POST /room-bookings/:id/check-in */
export async function checkInRoomBooking(bookingId: number, body: { guestCount: number }): Promise<RoomRental> {
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.checkIn(bookingId, body)));
}

/** POST /room-rentals (walk-in) */
export async function walkInRoomRental(body: WalkInInput): Promise<RoomRental> {
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.walkIn(body)));
}

/** POST /room-rentals/:id/extend */
export async function extendRoomRental(id: number, body: { expectedCheckoutAt: string }): Promise<RoomRental> {
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.extendRental(id, body)));
}

/** GET /room-rentals/:id/move-options */
export async function getMoveOptions(id: number, signal?: AbortSignal): Promise<MoveOptions> {
  return moveOptionsSchema.parse(await simulateRequest((backend) => backend.moveOptions(id), signal));
}

/** POST /room-rentals/:id/move */
export async function moveRoomRental(id: number, body: { roomId: number }): Promise<MoveResult> {
  return moveResultSchema.parse(await simulateRequest((backend) => backend.moveRental(id, body)));
}

/** GET /room-rentals/:id/checkout-preview (informative only) */
export async function getCheckoutPreview(id: number, signal?: AbortSignal): Promise<CheckoutPreview> {
  return checkoutPreviewSchema.parse(await simulateRequest((backend) => backend.checkoutPreview(id), signal));
}

/** POST /room-rentals/:id/check-out (idempotent) */
export async function checkOutRoomRental(id: number): Promise<RoomRental> {
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.checkOut(id)));
}

/** POST /room-rentals/:id/ready */
export async function confirmRoomReady(id: number): Promise<RoomRental> {
  return roomRentalSchema.parse(await simulateRequest((backend) => backend.confirmReady(id)));
}
