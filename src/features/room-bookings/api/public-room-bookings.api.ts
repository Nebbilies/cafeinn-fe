import {
  bookingLookupSchema, emailVerificationSchema, onlineBookingResultSchema, roomAvailabilitySchema, guestBookingSchema,
  type BookingLookup, type EmailVerification, type OnlineBookingResult, type GuestBooking, type RoomAvailability,
} from '../schemas/room-booking.schema.ts';
import type { AvailabilityCriteria, OnlineBookingInput, VerificationPurpose } from '../types/room-booking.types.ts';
import { simulateRequest } from './fixture-backend.ts';

// Guest endpoints (proposed contract). Backed by the fixture store until the backend exists:
// replace each body with a `requestJson` call to keep hooks and components unchanged.

/** GET /public/rooms/availability?date&guestCount&page&pageSize[&startTime&endTime] */
export async function getRoomAvailability(criteria: AvailabilityCriteria, signal?: AbortSignal): Promise<RoomAvailability> {
  return roomAvailabilitySchema.parse(await simulateRequest((backend) => backend.getAvailability(criteria), signal));
}

/** POST /public/email-verifications */
export async function requestEmailVerification(body: { email: string; purpose: VerificationPurpose }): Promise<EmailVerification> {
  return emailVerificationSchema.parse(await simulateRequest((backend) => backend.requestVerification(body.email, body.purpose)));
}

/** POST /public/room-bookings: verifies the code and holds the room atomically. */
export async function createOnlineBooking(body: OnlineBookingInput): Promise<OnlineBookingResult> {
  return onlineBookingResultSchema.parse(await simulateRequest((backend) => backend.createOnlineBooking(body)));
}

/** POST /public/booking-lookups */
export async function lookupBookings(body: { email: string; verificationCode: string }): Promise<BookingLookup> {
  return bookingLookupSchema.parse(await simulateRequest((backend) => backend.lookupBookings(body.email, body.verificationCode)));
}

/** POST /public/room-bookings/:id/cancel (lookup token) */
export async function cancelGuestBooking(body: { bookingId: number; token: string }): Promise<GuestBooking> {
  return guestBookingSchema.parse(await simulateRequest((backend) => backend.cancelAsGuest(body.bookingId, body.token)));
}
