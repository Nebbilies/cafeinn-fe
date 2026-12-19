import { z } from 'zod';

import { paginationSchema } from '../../../shared/api/pagination.schema.ts';
import { checkInBlockerSchema, roomRentalStatusSchema } from './room-rental.schema.ts';

// DTO schemas follow the proposed contract in docs/study-room-booking.md. API functions parse
// responses with them so a contract drift fails at the boundary instead of inside components.

const isoInstant = z.iso.datetime({ offset: true });
const localDate = z.iso.date();

export const roomStatusSchema = z.enum(['ACTIVE', 'MAINTENANCE']);
export const roomBookingStatusSchema = z.enum(['HELD', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW']);
export const roomBookingStatuses = roomBookingStatusSchema.options;
export const bookingActionSchema = z.enum(['CHECK_IN', 'CANCEL', 'MARK_NO_SHOW']);
export const bookingChannelSchema = z.enum(['ONLINE', 'STAFF_ASSISTED']);

const bookingWindowSchema = z.object({ firstDate: localDate, lastDate: localDate });
const clock = z.string().regex(/^\d{2}:\d{2}$/);

/** One half-hour cell of a room's day; the server decides `available` (V3). */
export const availabilityCellSchema = z.object({ startTime: clock, endTime: clock, startsAt: isoInstant, endsAt: isoInstant, available: z.boolean() });

/** Price preview of a room for the requested time range (V4); present only when a range was sent. */
export const roomEstimateSchema = z.object({
  amount: z.number().int().nonnegative(),
  billableMinutes: z.number().int().nonnegative(),
  roundingMinutes: z.number().int().positive(),
  minimumDurationMinutes: z.number().int().positive(),
  estimated: z.literal(true),
});

const availabilityRoomFields = {
  id: z.number().int(),
  code: z.string(),
  name: z.string(),
  capacity: z.number().int().positive(),
  hourlyRate: z.number().int().nonnegative(),
  minimumDurationMinutes: z.number().int().positive(),
  amenities: z.string().nullable(),
  roundingMinutes: z.number().int().positive(),
  slots: z.array(availabilityCellSchema).length(32),
  estimate: roomEstimateSchema.nullable(),
};

/** What both calendars share around their `items`: pagination, opening hours, horizon and the requested window. */
const availabilityEnvelopeFields = {
  pagination: paginationSchema,
  date: localDate,
  timeZone: z.literal('Asia/Ho_Chi_Minh'),
  opensAt: clock,
  closesAt: clock,
  slotMinutes: z.number().int().positive(),
  /** Dates that accept new bookings. */
  bookingWindow: bookingWindowSchema,
  window: z.object({ startTime: clock, endTime: clock, startsAt: isoInstant, endsAt: isoInstant }).nullable(),
  /** English server text; the screens keep their own Vietnamese note (V7). */
  advisoryNote: z.string(),
  emptyMessage: z.string().nullable(),
};

/** Guest calendar (`GET /public/rooms/availability`): cells only, no booking codes or contacts. */
export const roomAvailabilitySchema = z.object({
  items: z.array(z.object(availabilityRoomFields).strict()),
  ...availabilityEnvelopeFields,
});

/**
 * A stay that occupies a room on the staff calendar. The backend sends `HELD` and `IN_USE`;
 * `AWAITING_READY` (checked out, room not confirmed ready) exists only in the fixture (BL-057).
 */
export const busyIntervalSchema = z.object({
  kind: z.enum(['BOOKING', 'RENTAL']),
  status: z.enum(['HELD', 'IN_USE', 'AWAITING_READY']),
  bookingId: z.number().int().optional(),
  bookingCode: z.string().optional(),
  rentalId: z.number().int().optional(),
  startsAt: isoInstant,
  endsAt: isoInstant,
  contactName: z.string().nullable(),
  phone: z.string().nullable(),
});

/** Staff calendar (`GET /rooms/availability`): the same cells plus the occupying stays. */
export const roomScheduleSchema = z.object({
  items: z.array(z.object({ ...availabilityRoomFields, busyIntervals: z.array(busyIntervalSchema) })),
  ...availabilityEnvelopeFields,
});

/**
 * Staff booking (`GET /bookings`, `GET /bookings/:id`): flat room fields and the derived code, no price (B2).
 * `checkInBlocker` and `rental` exist only in the fixture (BL-057); the backend does not send them yet.
 */
export const roomBookingSchema = z.object({
  id: z.number().int(),
  bookingCode: z.string().regex(/^DP\d{3,}$/),
  roomId: z.number().int(),
  roomCode: z.string(),
  roomName: z.string(),
  contactName: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  channel: bookingChannelSchema,
  guestCount: z.number().int().positive(),
  status: roomBookingStatusSchema,
  /** `CANCEL` and `MARK_NO_SHOW` from the backend; the fixture adds `CHECK_IN` (BL-057). The client never derives eligibility (B3). */
  allowedActions: z.array(bookingActionSchema),
  expectedCheckinAt: isoInstant,
  expectedCheckoutAt: isoInstant,
  createdAt: isoInstant,
  checkInBlocker: checkInBlockerSchema.nullable().optional(),
  rental: z.object({ id: z.number().int(), status: roomRentalStatusSchema }).nullable().optional(),
});

/** `POST /bookings` answers with the booking and the advisory estimate; the price is locked at check-in (B4). */
export const createdRoomBookingSchema = roomBookingSchema.extend({ estimate: roomEstimateSchema, estimateNote: z.string() });

/** The guest booking keeps its proposed shape until the guest flow is aligned with the backend (BL-056, guest part). */
export const guestBookingSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  room: z.object({ id: z.number().int(), code: z.string(), name: z.string() }),
  contactName: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  channel: bookingChannelSchema,
  guestCount: z.number().int().positive(),
  expectedCheckinAt: isoInstant,
  expectedCheckoutAt: isoInstant,
  status: roomBookingStatusSchema,
  estimatedAmount: z.number().int().nonnegative(),
  hourlyRate: z.number().int().nonnegative(),
  allowedActions: z.array(bookingActionSchema),
  /** Why `CHECK_IN` is missing from a held booking (R4a); null otherwise. */
  checkInBlocker: checkInBlockerSchema.nullable(),
  /** The booking's latest rental, once checked in. */
  rental: z.object({ id: z.number().int(), status: roomRentalStatusSchema }).nullable(),
});

export const emailVerificationSchema = z.object({ maskedEmail: z.string(), expiresAt: isoInstant });
export const onlineBookingResultSchema = z.object({ booking: guestBookingSchema, confirmationEmailSent: z.boolean() });
export const bookingLookupSchema = z.object({ token: z.string(), expiresAt: isoInstant, bookings: z.array(guestBookingSchema) });
export const roomBookingPageSchema = z.object({ items: z.array(roomBookingSchema), pagination: paginationSchema });

export type RoomAvailability = z.infer<typeof roomAvailabilitySchema>;
export type RoomAvailabilityRoom = RoomAvailability['items'][number];
export type RoomSchedule = z.infer<typeof roomScheduleSchema>;
export type RoomScheduleRoom = RoomSchedule['items'][number];
export type BusyInterval = z.infer<typeof busyIntervalSchema>;
export type AvailabilityCell = z.infer<typeof availabilityCellSchema>;
export type RoomEstimate = z.infer<typeof roomEstimateSchema>;
export type RoomBooking = z.infer<typeof roomBookingSchema>;
export type CreatedRoomBooking = z.infer<typeof createdRoomBookingSchema>;
export type GuestBooking = z.infer<typeof guestBookingSchema>;
export type RoomBookingStatus = z.infer<typeof roomBookingStatusSchema>;
export type BookingAction = z.infer<typeof bookingActionSchema>;
export type BookingChannel = z.infer<typeof bookingChannelSchema>;
export type EmailVerification = z.infer<typeof emailVerificationSchema>;
export type OnlineBookingResult = z.infer<typeof onlineBookingResultSchema>;
export type BookingLookup = z.infer<typeof bookingLookupSchema>;
export type RoomBookingPage = z.infer<typeof roomBookingPageSchema>;

// Contact forms (KH09 online, BH09 staff-assisted). Messages are translation keys.

/** Removes spaces and dots so "090 123.4567" and "0901234567" compare equal. */
export function normalizePhone(value: string): string {
  return value.replace(/[\s.]/g, '');
}

const nameField = z.string().trim().min(1, 'roomBookings.errors.nameRequired').max(100, 'roomBookings.errors.nameTooLong');
const phoneField = z.string().trim()
  .min(1, 'roomBookings.errors.phoneRequired')
  .refine((value) => /^0\d{9}$/.test(normalizePhone(value)), 'roomBookings.errors.phoneInvalid');
const emailFormat = z.string().trim().max(100, 'roomBookings.errors.emailTooLong').pipe(z.email('roomBookings.errors.emailInvalid'));

export function bookingContactSchema({ channel, maxGuests }: { channel: BookingChannel; maxGuests: number }) {
  return z.object({
    contactName: nameField,
    phone: phoneField,
    email: channel === 'ONLINE'
      ? z.string().trim().min(1, 'roomBookings.errors.emailRequired').pipe(emailFormat)
      : z.string().trim().transform((value) => value || null).pipe(z.union([z.null(), emailFormat])),
    guestCount: z.number('roomBookings.errors.guestCount').int('roomBookings.errors.guestCount')
      .min(1, 'roomBookings.errors.guestCount').max(maxGuests, 'roomBookings.errors.guestCount'),
  });
}

export type BookingContactField = 'contactName' | 'phone' | 'email' | 'guestCount';
export type BookingContactErrors = Partial<Record<BookingContactField, string>>;
export type BookingContactValues = { contactName: string; phone: string; email: string; guestCount: number | string };

export function validateBookingContact(values: BookingContactValues, options: { channel: BookingChannel; maxGuests: number }) {
  const guestCount = typeof values.guestCount === 'string' && /^\d+$/.test(values.guestCount) ? Number(values.guestCount) : values.guestCount;
  const result = bookingContactSchema(options).safeParse({ ...values, guestCount });
  if (result.success) return { data: result.data, errors: {} as BookingContactErrors };
  const errors: BookingContactErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as BookingContactField;
    errors[field] ??= issue.message;
  }
  return { data: null, errors };
}

export const verificationCodeSchema = z.string().trim().regex(/^\d{6}$/, 'roomBookings.errors.codeFormat');
export const lookupEmailSchema = z.string().trim().min(1, 'roomBookings.errors.emailRequired').pipe(emailFormat);
