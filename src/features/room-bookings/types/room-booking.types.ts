import type { RoomBookingStatus } from '../schemas/room-booking.schema.ts';

export type VerificationPurpose = 'ROOM_BOOKING' | 'BOOKING_LOOKUP';

type BookingSlot = { roomId: number; start: string; end: string; guestCount: number };

export type OnlineBookingInput = BookingSlot & { contactName: string; phone: string; email: string; verificationCode: string };
export type StaffBookingInput = BookingSlot & { contactName: string; phone: string; email: string | null };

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
  holdExpiryMinutes: number;
  otpValidityMinutes: number;
  otpMaxAttempts: number;
  lookupTokenMinutes: number;
  defaultMinimumDurationMinutes: number;
  /** How early a held booking may be checked in (R3). */
  checkInEarlyMinutes: number;
  /** Billing block, configuration key KHOI_LAM_TRON_PHUT (R1). */
  roundingBlockMinutes: number;
};
