import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import {
  moveTargetReasonSchema, readyBlockerSchema, type MoveTargetReason, type ReadyBlocker,
} from '../schemas/room-rental.schema.ts';
import type { RoomBookingListCriteria } from '../types/room-booking.types.ts';
import { getRoomAvailability } from './public-room-bookings.api.ts';
import { getRoomBooking, getRoomSchedule, listRoomBookings } from './staff-room-bookings.api.ts';

export const roomBookingKeys = {
  availability: ['public', 'room-availability'] as const,
  availabilityFor: (date: string, guestCount: number) => [...roomBookingKeys.availability, date, guestCount] as const,
  schedule: ['private', 'room-schedule'] as const,
  scheduleFor: (date: string, guestCount: number) => [...roomBookingKeys.schedule, date, guestCount] as const,
  bookings: ['private', 'room-bookings'] as const,
  list: (criteria: RoomBookingListCriteria) => [...roomBookingKeys.bookings, 'list', criteria] as const,
  detail: (id: number) => [...roomBookingKeys.bookings, 'detail', id] as const,
};

// Availability is advisory and changes as others book: refresh often, keep the grid while refetching.
const scheduleCache = { staleTime: 15_000, refetchInterval: 60_000, placeholderData: keepPreviousData, retry: false } as const;

export function roomAvailabilityQueryOptions(date: string, guestCount: number) {
  return queryOptions({
    queryKey: roomBookingKeys.availabilityFor(date, guestCount),
    queryFn: ({ signal }) => getRoomAvailability({ date, guestCount }, signal),
    ...scheduleCache,
  });
}

export function roomScheduleQueryOptions(date: string, guestCount: number) {
  return queryOptions({
    queryKey: roomBookingKeys.scheduleFor(date, guestCount),
    queryFn: ({ signal }) => getRoomSchedule({ date, guestCount }, signal),
    ...scheduleCache,
  });
}

export function roomBookingListQueryOptions(criteria: RoomBookingListCriteria) {
  return queryOptions({
    queryKey: roomBookingKeys.list(criteria),
    queryFn: ({ signal }) => listRoomBookings(criteria, signal),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
  });
}

export function roomBookingDetailQueryOptions(id: number) {
  return queryOptions({
    queryKey: roomBookingKeys.detail(id),
    queryFn: ({ signal }) => getRoomBooking(id, signal),
    retry: false,
  });
}

const knownErrorCodes = new Set([
  'ROOM_UNAVAILABLE', 'SLOT_CONFLICT', 'GUEST_OVERLAP', 'CAPACITY_EXCEEDED', 'INVALID_TIME_RANGE', 'BELOW_MINIMUM_DURATION',
  'OTP_INVALID', 'OTP_EXPIRED', 'OTP_ATTEMPTS_EXCEEDED', 'EMAIL_SEND_FAILED', 'BOOKING_NOT_CANCELLABLE', 'BOOKING_NOT_FOUND',
  'LOOKUP_EXPIRED', 'VALIDATION_ERROR',
  // BL-057 rentals
  'CHECK_IN_NOT_ALLOWED', 'ROOM_OCCUPIED', 'ROOM_NOT_READY', 'RENTAL_NOT_FOUND', 'RENTAL_NOT_IN_USE', 'INVALID_EXTENSION',
  'MOVE_TARGET_UNAVAILABLE', 'ROOM_NOT_READY_TO_CONFIRM', 'CHECKOUT_FAILED',
  // BL-063: checkout or transfer needs a new order
  'SHIFT_NOT_OPEN',
]);

/** Rental errors that mean the data changed underneath: refresh the rental and the schedule. */
export const rentalDataErrorCodes = new Set(['SLOT_CONFLICT', 'ROOM_OCCUPIED', 'ROOM_NOT_READY', 'RENTAL_NOT_IN_USE', 'MOVE_TARGET_UNAVAILABLE', 'CHECK_IN_NOT_ALLOWED']);

/** Errors that mean the chosen slot is no longer bookable: the guest must pick again. */
export const slotErrorCodes = new Set(['ROOM_UNAVAILABLE', 'SLOT_CONFLICT', 'GUEST_OVERLAP', 'CAPACITY_EXCEEDED', 'INVALID_TIME_RANGE', 'BELOW_MINIMUM_DURATION']);

/** Translation key for an API error; unknown errors fall back to a generic message. */
export function roomBookingErrorKey(error: unknown): string {
  return apiErrorKey(error instanceof ApiError ? error.code : null);
}

/** Translation key for a stable error code (also used for codes passed back in the URL). */
export function apiErrorKey(code: string | null): string {
  return code && knownErrorCodes.has(code) ? `roomBookings.apiErrors.${code}` : 'roomBookings.apiErrors.generic';
}

export function apiErrorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

/** Why a transfer target was refused (`MOVE_TARGET_UNAVAILABLE`), when the error reports it. */
export function errorMoveReason(error: unknown): MoveTargetReason | null {
  if (!(error instanceof ApiError) || !('reason' in error)) return null;
  const parsed = moveTargetReasonSchema.safeParse(error.reason);
  return parsed.success ? parsed.data : null;
}

/** Blockers reported with `ROOM_NOT_READY_TO_CONFIRM`; empty when the error carries none. */
export function errorReadyBlockers(error: unknown): ReadyBlocker[] {
  if (!(error instanceof ApiError) || !('readyBlockers' in error)) return [];
  const parsed = readyBlockerSchema.array().safeParse(error.readyBlockers);
  return parsed.success ? parsed.data : [];
}

/** Attempts left after a wrong verification code, when the error reports it. */
export function remainingAttempts(error: unknown): number | null {
  if (!(error instanceof ApiError) || !('remainingAttempts' in error)) return null;
  return typeof error.remainingAttempts === 'number' ? error.remainingAttempts : null;
}
