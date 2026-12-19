import {
  bookingLookupSchema, emailChallengeSchema, guestBookingSchema, managementAccessSchema, onlineBookingResultSchema, roomAvailabilitySchema,
  type BookingLookup, type EmailChallenge, type GuestBooking, type ManagementAccess, type OnlineBookingResult, type RoomAvailability,
} from '../schemas/room-booking.schema.ts';
import type { AvailabilityCriteria, OnlineBookingInput } from '../types/room-booking.types.ts';
import { simulateRequest } from './fixture-backend.ts';

// Guest endpoints, anonymous apart from the management token. Backed by the fixture store until the
// HTTP branch is switched on (BL-056); the bodies, results and error codes are the backend's.

/** GET /public/rooms/availability?date&guestCount&page&pageSize[&startTime&endTime] */
export async function getRoomAvailability(criteria: AvailabilityCriteria, signal?: AbortSignal): Promise<RoomAvailability> {
  return roomAvailabilitySchema.parse(await simulateRequest((backend) => backend.getAvailability(criteria), signal));
}

/** POST /public/room-bookings/verification { email } → 202 { challenge, expiresAt, conditions } (K1) */
export async function requestBookingChallenge(body: { email: string }): Promise<EmailChallenge> {
  return emailChallengeSchema.parse(await simulateRequest((backend) => backend.requestVerification(body.email)));
}

/** POST /public/room-bookings { …, date, startTime, endTime, email, challenge, code } → 201 { booking, deliveryStatus } (K2, K3) */
export async function createOnlineBooking(body: OnlineBookingInput): Promise<OnlineBookingResult> {
  return onlineBookingResultSchema.parse(await simulateRequest((backend) => backend.createOnlineBooking(body)));
}

/** POST /public/room-bookings/management { email, challenge, code } → { accessToken, expiresAt } (K4) */
export async function exchangeManagementToken(body: { email: string; challenge: string; code: string }): Promise<ManagementAccess> {
  return managementAccessSchema.parse(await simulateRequest((backend) => backend.exchangeManagementToken(body)));
}

/** POST /public/room-bookings/lookup (Bearer token) → { email, bookings } */
export async function lookupBookings(body: { accessToken: string }): Promise<BookingLookup> {
  return bookingLookupSchema.parse(await simulateRequest((backend) => backend.lookupBookings(body.accessToken)));
}

/** POST /public/room-bookings/cancel { bookingCode } (Bearer token) → the cancelled booking (K5) */
export async function cancelGuestBooking(body: { bookingCode: string; accessToken: string }): Promise<GuestBooking> {
  return guestBookingSchema.parse(await simulateRequest((backend) => backend.cancelAsGuest({ bookingCode: body.bookingCode }, body.accessToken)));
}
