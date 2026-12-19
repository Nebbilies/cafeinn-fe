import {
  createdRoomBookingSchema, roomBookingPageSchema, roomBookingSchema, roomScheduleSchema,
  type CreatedRoomBooking, type RoomBooking, type RoomBookingPage, type RoomSchedule,
} from '../schemas/room-booking.schema.ts';
import type { AvailabilityCriteria, RoomBookingListCriteria, StaffBookingInput } from '../types/room-booking.types.ts';
import { simulateRequest } from './fixture-backend.ts';

// Staff endpoints (permission `rooms.manage` or `sales.manage`). Backed by the fixture store
// until the backend exists; replace each body with a `staffRequest` call.

/** GET /rooms/availability?date&guestCount&page&pageSize[&startTime&endTime] (rooms.manage or sales.manage) */
export async function getRoomSchedule(criteria: AvailabilityCriteria, signal?: AbortSignal): Promise<RoomSchedule> {
  return roomScheduleSchema.parse(await simulateRequest((backend) => backend.getSchedule(criteria), signal));
}

/** GET /bookings?page&pageSize&search&status&roomId&sort (B13: `sort` is always sent; B14: `search` trimmed, ≤ 100 characters) */
export async function listRoomBookings(criteria: RoomBookingListCriteria, signal?: AbortSignal): Promise<RoomBookingPage> {
  return roomBookingPageSchema.parse(await simulateRequest((backend) => backend.listBookings(criteria), signal));
}

/** GET /bookings/:id */
export async function getRoomBooking(id: number, signal?: AbortSignal): Promise<RoomBooking> {
  return roomBookingSchema.parse(await simulateRequest((backend) => backend.getBooking(id), signal));
}

/** POST /bookings { roomId, date, startTime, endTime, guestCount, contactName, phone, email? } (B6); answers with the advisory estimate (B4). */
export async function createStaffBooking(body: StaffBookingInput): Promise<CreatedRoomBooking> {
  return createdRoomBookingSchema.parse(await simulateRequest((backend) => backend.createStaffBooking(body)));
}

/** POST /bookings/:id/cancel { reason } (B7) */
export async function cancelRoomBooking(id: number, body: { reason: string }): Promise<RoomBooking> {
  return roomBookingSchema.parse(await simulateRequest((backend) => backend.cancelAsStaff(id, body)));
}

/** POST /bookings/:id/no-show */
export async function markRoomBookingNoShow(id: number): Promise<RoomBooking> {
  return roomBookingSchema.parse(await simulateRequest((backend) => backend.markNoShow(id)));
}
