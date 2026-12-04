import {
  roomBookingPageSchema, roomBookingSchema, roomScheduleSchema,
  type RoomBooking, type RoomBookingPage, type RoomSchedule,
} from '../schemas/room-booking.schema.ts';
import type { RoomBookingListCriteria, StaffBookingInput } from '../types/room-booking.types.ts';
import { simulateRequest } from './fixture-backend.ts';

// Staff endpoints (proposed contract, permission `sales.manage`). Backed by the fixture store
// until the backend exists; replace each body with a `staffRequest` call.

/** GET /room-schedule?date&guestCount */
export async function getRoomSchedule(query: { date: string; guestCount: number }, signal?: AbortSignal): Promise<RoomSchedule> {
  return roomScheduleSchema.parse(await simulateRequest((backend) => backend.getSchedule(query.date, query.guestCount), signal));
}

/** GET /room-bookings?page&pageSize&search&status&roomId&sort */
export async function listRoomBookings(criteria: RoomBookingListCriteria, signal?: AbortSignal): Promise<RoomBookingPage> {
  return roomBookingPageSchema.parse(await simulateRequest((backend) => backend.listBookings(criteria), signal));
}

/** GET /room-bookings/:id */
export async function getRoomBooking(id: number, signal?: AbortSignal): Promise<RoomBooking> {
  return roomBookingSchema.parse(await simulateRequest((backend) => backend.getBooking(id), signal));
}

/** POST /room-bookings (staff-assisted, no verification code) */
export async function createStaffBooking(body: StaffBookingInput): Promise<RoomBooking> {
  return roomBookingSchema.parse(await simulateRequest((backend) => backend.createStaffBooking(body)));
}

/** POST /room-bookings/:id/cancel */
export async function cancelRoomBooking(id: number): Promise<RoomBooking> {
  return roomBookingSchema.parse(await simulateRequest((backend) => backend.cancelAsStaff(id)));
}

/** POST /room-bookings/:id/no-show */
export async function markRoomBookingNoShow(id: number): Promise<RoomBooking> {
  return roomBookingSchema.parse(await simulateRequest((backend) => backend.markNoShow(id)));
}
