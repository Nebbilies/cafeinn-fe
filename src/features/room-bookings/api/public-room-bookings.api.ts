import {
  bookingLookupSchema, emailChallengeSchema, guestBookingSchema, managementAccessSchema, onlineBookingResultSchema, roomAvailabilitySchema,
  type BookingLookup, type EmailChallenge, type GuestBooking, type ManagementAccess, type OnlineBookingResult, type RoomAvailability,
} from '../schemas/room-booking.schema.ts';
import type { AvailabilityCriteria, OnlineBookingInput } from '../types/room-booking.types.ts';
import { requestJson } from '../../../shared/api/http-client.ts';
import { liveRoomsEnabled, publicEnvironment } from '../../../shared/config/env.ts';
import { simulateRequest } from './fixture-backend.ts';
import { availabilityQuery } from './staff-room-bookings.api.ts';

const base = `${publicEnvironment.apiBaseUrl}/public`;

/** Anonymous JSON call: never carries the staff session; the management token goes as a Bearer header. */
const postPublic = (path: string, body: unknown, accessToken?: string): Promise<unknown> => requestJson(`${base}${path}`, {
  method: 'POST',
  credentials: 'omit',
  cache: 'no-store',
  headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
  body: JSON.stringify(body),
});

// Guest endpoints, anonymous apart from the management token. With NEXT_PUBLIC_LIVE_ROOMS on each one calls the
// path in its comment; otherwise it runs on the fixture store with the same bodies, results and error codes.

/** GET /public/rooms/availability?date&guestCount&page&pageSize[&startTime&endTime] */
export async function getRoomAvailability(criteria: AvailabilityCriteria, signal?: AbortSignal): Promise<RoomAvailability> {
  if (!liveRoomsEnabled) return roomAvailabilitySchema.parse(await simulateRequest((backend) => backend.getAvailability(criteria), signal));
  return roomAvailabilitySchema.parse(await requestJson(`${base}/rooms/availability${availabilityQuery(criteria)}`, { credentials: 'omit', cache: 'no-store', signal }));
}

/** POST /public/room-bookings/verification { email } → 202 { challenge, expiresAt, conditions } (K1) */
export async function requestBookingChallenge(body: { email: string }): Promise<EmailChallenge> {
  return emailChallengeSchema.parse(await (liveRoomsEnabled ? postPublic('/room-bookings/verification', body) : simulateRequest((backend) => backend.requestVerification(body.email))));
}

/** POST /public/room-bookings { …, date, startTime, endTime, email, challenge, code } → 201 { booking, deliveryStatus } (K2, K3) */
export async function createOnlineBooking(body: OnlineBookingInput): Promise<OnlineBookingResult> {
  return onlineBookingResultSchema.parse(await (liveRoomsEnabled ? postPublic('/room-bookings', body) : simulateRequest((backend) => backend.createOnlineBooking(body))));
}

/** POST /public/room-bookings/management { email, challenge, code } → { accessToken, expiresAt } (K4) */
export async function exchangeManagementToken(body: { email: string; challenge: string; code: string }): Promise<ManagementAccess> {
  return managementAccessSchema.parse(await (liveRoomsEnabled ? postPublic('/room-bookings/management', body) : simulateRequest((backend) => backend.exchangeManagementToken(body))));
}

/** POST /public/room-bookings/lookup (Bearer token) → { email, bookings } */
export async function lookupBookings(body: { accessToken: string }): Promise<BookingLookup> {
  return bookingLookupSchema.parse(await (liveRoomsEnabled ? postPublic('/room-bookings/lookup', {}, body.accessToken) : simulateRequest((backend) => backend.lookupBookings(body.accessToken))));
}

/** POST /public/room-bookings/cancel { bookingCode } (Bearer token) → the cancelled booking (K5) */
export async function cancelGuestBooking(body: { bookingCode: string; accessToken: string }): Promise<GuestBooking> {
  return guestBookingSchema.parse(await (liveRoomsEnabled ? postPublic('/room-bookings/cancel', { bookingCode: body.bookingCode }, body.accessToken) : simulateRequest((backend) => backend.cancelAsGuest({ bookingCode: body.bookingCode }, body.accessToken))));
}
