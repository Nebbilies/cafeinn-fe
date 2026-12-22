import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { ApiError } from '../../../shared/api/api-error.ts';
import {
  moveTargetReasonSchema, readyBlockerSchema, type MoveTargetReason, type ReadyBlocker,
} from '../schemas/room-rental.schema.ts';
import type { AvailabilityCriteria, RoomBookingListCriteria } from '../types/room-booking.types.ts';
import { getRoomAvailability } from './public-room-bookings.api.ts';
import { getRoomBooking, getRoomSchedule, listRoomBookings } from './staff-room-bookings.api.ts';
import { roomRentalKeys } from './room-rentals.queries.ts';

type RoomSlotCriteria = {
  audience: 'guest' | 'staff';
  date: string;
  guestCount: number;
  roomId: number;
  window: NonNullable<AvailabilityCriteria['window']> | null;
};

export const roomBookingKeys = {
  availability: ['public', 'room-availability'] as const,
  availabilityFor: (criteria: AvailabilityCriteria) => [...roomBookingKeys.availability, criteria] as const,
  schedule: ['private', 'room-schedule'] as const,
  scheduleFor: (criteria: AvailabilityCriteria) => [...roomBookingKeys.schedule, criteria] as const,
  bookings: ['private', 'room-bookings'] as const,
  list: (criteria: RoomBookingListCriteria) => [...roomBookingKeys.bookings, 'list', criteria] as const,
  detail: (id: number) => [...roomBookingKeys.bookings, 'detail', id] as const,
};

// Availability is advisory and changes as others book: refresh often, keep the grid while refetching.
const scheduleCache = { staleTime: 15_000, refetchInterval: 60_000, placeholderData: keepPreviousData, retry: false } as const;

export function roomAvailabilityQueryOptions(criteria: AvailabilityCriteria) {
  return queryOptions({
    queryKey: roomBookingKeys.availabilityFor(criteria),
    queryFn: ({ signal }) => getRoomAvailability(criteria, signal),
    ...scheduleCache,
  });
}

export function roomScheduleQueryOptions(criteria: AvailabilityCriteria) {
  return queryOptions({
    queryKey: roomBookingKeys.scheduleFor(criteria),
    queryFn: ({ signal }) => getRoomSchedule(criteria, signal),
    ...scheduleCache,
  });
}

export function roomSlotQueryOptions({ audience, date, guestCount, roomId, window }: RoomSlotCriteria) {
  const getPage = audience === 'guest' ? getRoomAvailability : getRoomSchedule;
  const rootKey = audience === 'guest' ? roomBookingKeys.availability : roomBookingKeys.schedule;

  return queryOptions({
    queryKey: [...rootKey, 'slot', { date, guestCount, roomId, window }] as const,
    enabled: roomId > 0 && window !== null,
    staleTime: scheduleCache.staleTime,
    retry: false,
    queryFn: async ({ signal }) => {
      // A time filter removes busy rooms, so a room's calendar page can change.
      for (let page = 1; ; page += 1) {
        signal.throwIfAborted();
        const data = await getPage({ date, guestCount, window, page, pageSize: 50 }, signal);
        const room = data.items.find((item) => item.id === roomId);
        if (room) return { data, room };
        if (page >= data.pagination.totalPages) return null;
      }
    },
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
  // Backend codes of bookings (B8, B9)
  'ROOM_UNAVAILABLE', 'ROOM_NOT_FOUND', 'BOOKING_SLOT_TAKEN', 'CUSTOMER_BOOKING_CONFLICT', 'ROOM_CAPACITY_EXCEEDED', 'BOOKING_CONFLICT',
  // Rental codes that the backend shares with the fixture (BL-057); CAPACITY_EXCEEDED stays a transfer reason
  'SLOT_CONFLICT', 'CAPACITY_EXCEEDED', 'INVALID_TIME_RANGE',
  // Guest verification and management (K1–K8)
  'VERIFICATION_INVALID', 'VERIFICATION_EXPIRED', 'BOOKING_ACCESS_REQUIRED', 'RATE_LIMITED', 'ORIGIN_REJECTED',
  'ROOM_BOOKING_VERIFICATION_UNAVAILABLE', 'EMAIL_SEND_FAILED', 'BOOKING_NOT_CANCELLABLE', 'BOOKING_NOT_FOUND', 'INVALID_INPUT',
  // BL-057 rentals
  'CHECK_IN_NOT_ALLOWED', 'ROOM_OCCUPIED', 'ROOM_NOT_READY', 'RENTAL_NOT_FOUND', 'RENTAL_NOT_IN_USE', 'INVALID_EXTENSION',
  'MOVE_TARGET_UNAVAILABLE', 'ROOM_NOT_READY_TO_CONFIRM', 'CHECKOUT_FAILED',
  // BL-063: checkout or transfer needs a new order; since D22 also check-in and walk-in
  'SHIFT_NOT_OPEN',
  // Live rentals (N9, M5): a transfer chain that moved underneath, a misconfigured policy, a missing permission
  'RENTAL_TRANSFER_CHANGED', 'ROOM_POLICY_INVALID', 'BOOKING_POLICY_INVALID', 'FORBIDDEN',
]);

/** Rental errors that mean the data changed underneath: refresh the rental and the schedule. */
export const rentalDataErrorCodes = new Set(['SLOT_CONFLICT', 'ROOM_OCCUPIED', 'ROOM_NOT_READY', 'RENTAL_NOT_IN_USE', 'MOVE_TARGET_UNAVAILABLE', 'CHECK_IN_NOT_ALLOWED', 'RENTAL_TRANSFER_CHANGED']);

/** Errors that mean the chosen slot is no longer bookable: the guest must pick again. */
export const slotErrorCodes = new Set(['ROOM_UNAVAILABLE', 'ROOM_NOT_FOUND', 'BOOKING_SLOT_TAKEN', 'CUSTOMER_BOOKING_CONFLICT', 'ROOM_CAPACITY_EXCEEDED']);

/** Translation key for an API error; unknown errors fall back to a generic message. */
export function roomBookingErrorKey(error: unknown): string {
  return apiErrorKey(error instanceof ApiError ? error.code : null);
}

/** `fetch` rejects with a `TypeError` when no answer arrived (offline, connection reset). */
export const isNetworkError = (error: unknown) => error instanceof TypeError;

const policyErrorCodes = new Set(['ROOM_POLICY_INVALID', 'BOOKING_POLICY_INVALID']);

/**
 * D27: the write may or may not have happened. A network error, an answer that fails parsing (a 2xx in an
 * unexpected shape) or a 5xx other than the two policy codes; a cancelled request is not one.
 */
export function isUnknownOutcome(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500 && !policyErrorCodes.has(error.code);
  if (error instanceof DOMException && error.name === 'AbortError') return false;
  return error instanceof Error;
}

/** N11: checkout and the ready confirmation are replay-safe and retry once, after a network error only. */
export const retryOnceAfterNetworkError = (failureCount: number, error: Error) => failureCount < 1 && isNetworkError(error);

/** The message of a failed rental write: the unknown-outcome text (N12) or the code's text. */
export function rentalWriteErrorKey(error: unknown): string {
  return isUnknownOutcome(error) ? 'roomBookings.rental.unknownOutcome' : roomBookingErrorKey(error);
}

/**
 * N12: what to reload so staff see the real state after an unknown outcome or a data error. Only query
 * keys: nothing is resent.
 */
export function rentalRefreshKeys({ rentalId, moveOptions = false }: { rentalId?: number; moveOptions?: boolean }) {
  return [
    ...(rentalId === undefined ? [] : [roomRentalKeys.detail(rentalId), ...(moveOptions ? [roomRentalKeys.moveOptions(rentalId)] : [])]),
    roomBookingKeys.schedule, roomBookingKeys.availability, roomBookingKeys.bookings,
  ];
}

/** Translation key for a stable error code (also used for codes passed back in the URL). */
export function apiErrorKey(code: string | null): string {
  return code && knownErrorCodes.has(code) ? `roomBookings.apiErrors.${code}` : 'roomBookings.apiErrors.generic';
}

export function apiErrorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

/** A field of the error's details: the backend's `error` object, or the fixture's details (N9). */
function errorDetail(error: unknown, field: string): unknown {
  if (!(error instanceof ApiError) || typeof error.details !== 'object' || error.details === null) return undefined;
  return (error.details as Record<string, unknown>)[field];
}

/** Why a transfer target was refused (`MOVE_TARGET_UNAVAILABLE`), when the error reports it. */
export function errorMoveReason(error: unknown): MoveTargetReason | null {
  const parsed = moveTargetReasonSchema.safeParse(errorDetail(error, 'reason'));
  return parsed.success ? parsed.data : null;
}

/** Blockers reported with `ROOM_NOT_READY_TO_CONFIRM`; empty when the error carries none. */
export function errorReadyBlockers(error: unknown): ReadyBlocker[] {
  const parsed = readyBlockerSchema.array().safeParse(errorDetail(error, 'readyBlockers'));
  return parsed.success ? parsed.data : [];
}
