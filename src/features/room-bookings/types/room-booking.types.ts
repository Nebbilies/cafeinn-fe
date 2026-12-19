import type { RoomBookingStatus } from '../schemas/room-booking.schema.ts';

export type VerificationPurpose = 'ROOM_BOOKING' | 'BOOKING_LOOKUP';

type BookingSlot = { roomId: number; start: string; end: string; guestCount: number };

export type OnlineBookingInput = BookingSlot & { contactName: string; phone: string; email: string; verificationCode: string };
/** Body of `POST /bookings` (B6): the Vietnam date and the `HH:MM` boundaries of the selection. */
export type StaffBookingInput = {
  roomId: number;
  date: string;
  startTime: string;
  endTime: string;
  guestCount: number;
  contactName: string;
  phone: string;
  email: string | null;
};

/**
 * Request of both availability calendars (V1, V2): the day, the party, the page of rooms and an optional
 * time range, which makes every room carry a price estimate (V4). All of it is in the query key.
 */
export type AvailabilityCriteria = {
  date: string;
  guestCount: number;
  page?: number;
  pageSize?: number;
  /** `HH:MM` boundaries of a chosen range in Vietnam time; both or neither. */
  window?: { startTime: string; endTime: string } | null;
};

export const roomBookingSorts = ['start-desc', 'start-asc', 'code-desc', 'code-asc'] as const;
export type RoomBookingSort = (typeof roomBookingSorts)[number];
export const roomBookingPageSizes = [10, 25, 50] as const;
export type RoomBookingPageSize = (typeof roomBookingPageSizes)[number];

/** Request criteria for the staff booking list (BH08Bookings). */
export type RoomBookingListCriteria = {
  page: number;
  pageSize: RoomBookingPageSize;
  search: string;
  status: RoomBookingStatus | null;
  roomId: number | null;
  sort: RoomBookingSort;
};

/** Temporary business values owned by the backend; see "Backend gaps" in the specification. */
export type RoomBookingPolicy = {
  opensAt: string;
  closesAt: string;
  slotMinutes: number;
  bookingHorizonDays: number;
  guestCancelDeadlineMinutes: number;
  /** A hold stops blocking its room this long after the booked start; `MARK_NO_SHOW` is offered from then (B11). */
  holdExpiryMinutes: number;
  /** The expiry sweep runs on this cadence, so the release lags the grace by up to this long. */
  holdSweepSeconds: number;
  otpValidityMinutes: number;
  otpMaxAttempts: number;
  lookupTokenMinutes: number;
  defaultMinimumDurationMinutes: number;
  /** How early a held booking may be checked in (R3). */
  checkInEarlyMinutes: number;
  /** Billing block, configuration key KHOI_LAM_TRON_PHUT (R1). */
  roundingBlockMinutes: number;
};
