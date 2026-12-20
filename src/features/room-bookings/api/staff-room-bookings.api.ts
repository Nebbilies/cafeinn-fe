import {
  createdRoomBookingSchema, roomBookingPageSchema, roomBookingSchema, roomScheduleSchema,
  type CreatedRoomBooking, type RoomBooking, type RoomBookingPage, type RoomSchedule,
} from '../schemas/room-booking.schema.ts';
import type { AvailabilityCriteria, RoomBookingListCriteria, StaffBookingInput } from '../types/room-booking.types.ts';
import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { queryString } from '../../../shared/api/query-string.ts';
import { liveRoomsEnabled, publicEnvironment } from '../../../shared/config/env.ts';
import { simulateRequest } from './fixture-backend.ts';

const base = publicEnvironment.apiBaseUrl;

/** The calendar query shared by both availability endpoints: a window is both times or neither. */
export const availabilityQuery = (criteria: AvailabilityCriteria) => queryString({
  date: criteria.date, guestCount: criteria.guestCount, page: criteria.page, pageSize: criteria.pageSize,
  startTime: criteria.window?.startTime, endTime: criteria.window?.endTime,
});

// Staff endpoints (permission `rooms.manage` or `sales.manage`). With NEXT_PUBLIC_LIVE_ROOMS on each one
// calls the path in its comment with the staff session; otherwise it runs on the fixture store.

/** GET /rooms/availability?date&guestCount&page&pageSize[&startTime&endTime] (rooms.manage or sales.manage) */
export async function getRoomSchedule(criteria: AvailabilityCriteria, signal?: AbortSignal): Promise<RoomSchedule> {
  if (!liveRoomsEnabled) return roomScheduleSchema.parse(await simulateRequest((backend) => backend.getSchedule(criteria), signal));
  return roomScheduleSchema.parse(await requestStaffJson(`${base}/rooms/availability${availabilityQuery(criteria)}`, 'GET', undefined, signal));
}

/** GET /bookings?page&pageSize&search&status&roomId&sort (B13: `sort` is always sent; B14: `search` trimmed, ≤ 100 characters) */
export async function listRoomBookings(criteria: RoomBookingListCriteria, signal?: AbortSignal): Promise<RoomBookingPage> {
  if (!liveRoomsEnabled) return roomBookingPageSchema.parse(await simulateRequest((backend) => backend.listBookings(criteria), signal));
  const query = queryString({ page: criteria.page, pageSize: criteria.pageSize, search: criteria.search.trim(), status: criteria.status, roomId: criteria.roomId, sort: criteria.sort });
  return roomBookingPageSchema.parse(await requestStaffJson(`${base}/bookings${query}`, 'GET', undefined, signal));
}

/** GET /bookings/:id */
export async function getRoomBooking(id: number, signal?: AbortSignal): Promise<RoomBooking> {
  if (!liveRoomsEnabled) return roomBookingSchema.parse(await simulateRequest((backend) => backend.getBooking(id), signal));
  return roomBookingSchema.parse(await requestStaffJson(`${base}/bookings/${id}`, 'GET', undefined, signal));
}

/** POST /bookings { roomId, date, startTime, endTime, guestCount, contactName, phone, email? } (B6); answers with the advisory estimate (B4). */
export async function createStaffBooking(body: StaffBookingInput): Promise<CreatedRoomBooking> {
  const result: unknown = liveRoomsEnabled ? await requestStaffJson(`${base}/bookings`, 'POST', body) : await simulateRequest((backend) => backend.createStaffBooking(body));
  return createdRoomBookingSchema.parse(result);
}

/** POST /bookings/:id/cancel { reason } (B7) */
export async function cancelRoomBooking(id: number, body: { reason: string }): Promise<RoomBooking> {
  const result: unknown = liveRoomsEnabled ? await requestStaffJson(`${base}/bookings/${id}/cancel`, 'POST', body) : await simulateRequest((backend) => backend.cancelAsStaff(id, body));
  return roomBookingSchema.parse(result);
}

/** POST /bookings/:id/no-show */
export async function markRoomBookingNoShow(id: number): Promise<RoomBooking> {
  const result: unknown = liveRoomsEnabled ? await requestStaffJson(`${base}/bookings/${id}/no-show`, 'POST') : await simulateRequest((backend) => backend.markNoShow(id));
  return roomBookingSchema.parse(result);
}
