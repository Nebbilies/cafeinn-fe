import { ApiError } from '../../../shared/api/api-error.ts';
import {
  failingEmailMarker, fixtureVerificationCode, type FixtureBooking, type FixtureRoom,
} from '../fixtures/room-bookings.fixture.ts';
import { queryRoomBookings } from '../room-booking-list.ts';
import {
  bookingWindow, intervalsOverlap, isDateInWindow, parseTime, toInstant, vietnamDate, vietnamMinutes, estimatePrice,
  type Interval, type LocalDate,
} from '../room-schedule.ts';
import {
  bookingContactSchema, normalizePhone,
  type BookingAction, type BookingLookup, type EmailVerification, type OnlineBookingResult,
  type RoomAvailability, type RoomBooking, type RoomBookingPage, type RoomSchedule, type RoomScheduleBlock,
} from '../schemas/room-booking.schema.ts';
import type { MoveTargetReason, ReadyBlocker } from '../schemas/room-rental.schema.ts';
import type {
  OnlineBookingInput, RoomBookingListCriteria, StaffBookingInput, VerificationPurpose,
} from '../types/room-booking.types.ts';
import {
  bookingCode, createFixtureState, minuteMs, rentalStatus, type FixtureState, type FixtureStateOptions,
} from './room-fixture-state.ts';

type RoomBookingErrorDetails = { remainingAttempts?: number; reason?: MoveTargetReason; readyBlockers?: ReadyBlocker[] };

/**
 * API error carrying the stable code. `remainingAttempts` accompanies `OTP_INVALID`, `reason`
 * accompanies `MOVE_TARGET_UNAVAILABLE` and `readyBlockers` `ROOM_NOT_READY_TO_CONFIRM`.
 */
export class RoomBookingError extends ApiError {
  readonly remainingAttempts?: number;
  readonly reason?: MoveTargetReason;
  readonly readyBlockers?: ReadyBlocker[];

  constructor(status: number, code: string, details: RoomBookingErrorDetails = {}) {
    super(status, code);
    this.remainingAttempts = details.remainingAttempts;
    this.reason = details.reason;
    this.readyBlockers = details.readyBlockers;
  }
}

type Audience = 'guest' | 'staff';

const sameEmail = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const maskEmail = (email: string) => {
  const [local, domain] = email.trim().split('@');
  return `${local.slice(0, 1)}***@${domain}`;
};

/**
 * In-memory stand-in for the booking backend. It applies the specification's rules so the UI
 * can be exercised end to end; the real backend remains the authority once endpoints exist.
 */
export function createRoomBookingStore(options: FixtureStateOptions | FixtureState) {
  const state = 'expireHolds' in options ? options : createFixtureState(options);
  const { rooms, policy, bookings, rentals, time, today, roomById, activeBookings, expireHolds } = state;
  const codes = new Map<string, { code: string; expiresAt: number; attempts: number }>();
  const lookups = new Map<string, { email: string; expiresAt: number }>();
  let nextToken = 1;

  const window = () => bookingWindow(today(), policy.bookingHorizonDays);

  function allowedActions(booking: FixtureBooking, audience: Audience): BookingAction[] {
    if (booking.status !== 'HELD') return [];
    const start = Date.parse(booking.start);
    if (audience === 'guest') return time() <= start - policy.guestCancelDeadlineMinutes * minuteMs ? ['CANCEL'] : [];
    return [
      ...(state.checkInBlocker(booking) === null ? ['CHECK_IN' as const] : []),
      'CANCEL',
      ...(time() >= start ? ['MARK_NO_SHOW' as const] : []),
    ];
  }

  function toDto(booking: FixtureBooking, audience: Audience): RoomBooking {
    const room = roomById(booking.roomId)!;
    const rental = audience === 'staff' ? state.latestRental(booking.id) : undefined;
    const minutes = (Date.parse(booking.end) - Date.parse(booking.start)) / minuteMs;
    return {
      id: booking.id,
      code: bookingCode(booking.id),
      room: { id: room.id, code: room.code, name: room.name },
      contactName: booking.contactName,
      phone: booking.phone,
      email: booking.email,
      channel: booking.channel,
      guestCount: booking.guestCount,
      expectedCheckinAt: booking.start,
      expectedCheckoutAt: booking.end,
      status: booking.status,
      estimatedAmount: estimatePrice(room.hourlyRate, minutes),
      hourlyRate: room.hourlyRate,
      allowedActions: allowedActions(booking, audience),
      checkInBlocker: audience === 'staff' ? state.checkInBlocker(booking) : null,
      rental: rental ? { id: rental.id, status: rentalStatus(rental) } : null,
    };
  }

  const dayInterval = (date: LocalDate): Interval => ({ start: toInstant(date, 0), end: toInstant(date, 24 * 60) });
  // A checked-in booking is represented on the grid by its rental (R18).
  const rentalBlocks = (roomId: number, range: Interval) => rentals.filter((rental) => rental.roomId === roomId).flatMap((rental): RoomScheduleBlock[] => {
    const interval = state.rentalInterval(rental);
    if (!interval || !intervalsOverlap(interval, range)) return [];
    return [{
      kind: 'RENTAL', ...interval, bookingId: rental.bookingId,
      bookingCode: rental.bookingId === null ? null : bookingCode(rental.bookingId), rentalId: rental.id,
      status: rentalStatus(rental) === 'IN_USE' ? 'IN_USE' : 'AWAITING_READY', contactName: rental.contactName, phone: rental.phone,
    }];
  });
  const roomBlocks = (roomId: number, range: Interval): RoomScheduleBlock[] => [
    ...bookings.filter((booking) => booking.roomId === roomId && booking.status === 'HELD' && intervalsOverlap(booking, range)).map((booking): RoomScheduleBlock => ({
      kind: 'BOOKING', start: booking.start, end: booking.end, bookingId: booking.id, bookingCode: bookingCode(booking.id), rentalId: null,
      status: 'HELD', contactName: booking.contactName, phone: booking.phone,
    })),
    ...rentalBlocks(roomId, range),
  ].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  const roomSummary = ({ id, code, name, capacity, hourlyRate, minimumDurationMinutes, status }: FixtureRoom) => (
    { id, code, name, capacity, hourlyRate, minimumDurationMinutes, status }
  );
  const dayFields = (date: LocalDate) => ({
    date, opensAt: policy.opensAt, closesAt: policy.closesAt, slotMinutes: policy.slotMinutes, bookingWindow: window(),
  });

  function verify(email: string, purpose: VerificationPurpose, code: string) {
    const key = `${purpose}:${email.trim().toLowerCase()}`;
    const entry = codes.get(key);
    if (!entry || time() >= entry.expiresAt) throw new RoomBookingError(400, 'OTP_EXPIRED');
    if (entry.attempts >= policy.otpMaxAttempts) throw new RoomBookingError(400, 'OTP_ATTEMPTS_EXCEEDED');
    if (code.trim() !== entry.code) {
      entry.attempts += 1;
      const remainingAttempts = policy.otpMaxAttempts - entry.attempts;
      if (remainingAttempts <= 0) throw new RoomBookingError(400, 'OTP_ATTEMPTS_EXCEEDED');
      throw new RoomBookingError(400, 'OTP_INVALID', { remainingAttempts });
    }
    return () => codes.delete(key);
  }

  /** Re-checks room, time and both conflict rules, then holds the room (one "transaction"). */
  function create(input: StaffBookingInput, channel: FixtureBooking['channel']): FixtureBooking {
    expireHolds();
    const parsed = bookingContactSchema({ channel, maxGuests: 255 }).safeParse({ ...input, email: input.email ?? '' });
    if (!parsed.success) throw new RoomBookingError(400, 'VALIDATION_ERROR');
    const room = roomById(input.roomId);
    if (!room || room.status !== 'ACTIVE') throw new RoomBookingError(409, 'ROOM_UNAVAILABLE');
    const start = new Date(input.start);
    const end = new Date(input.end);
    const date = vietnamDate(start);
    const startMinutes = vietnamMinutes(start);
    const endMinutes = (end.getTime() - Date.parse(toInstant(date, 0))) / minuteMs;
    const open = parseTime(policy.opensAt);
    const close = parseTime(policy.closesAt);
    const aligned = (minutes: number) => (minutes - open) % policy.slotMinutes === 0;
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || !(startMinutes < endMinutes) || startMinutes < open || endMinutes > close
      || !aligned(startMinutes) || !aligned(endMinutes) || start.getTime() < time() || !isDateInWindow(date, window())) {
      throw new RoomBookingError(400, 'INVALID_TIME_RANGE');
    }
    if (input.guestCount > room.capacity) throw new RoomBookingError(400, 'CAPACITY_EXCEEDED');
    if (endMinutes - startMinutes < room.minimumDurationMinutes) throw new RoomBookingError(400, 'BELOW_MINIMUM_DURATION');
    const interval = { start: start.toISOString(), end: end.toISOString() };
    if (state.occupiedIntervals(room.id).some((busy) => intervalsOverlap(busy, interval))) throw new RoomBookingError(409, 'SLOT_CONFLICT');
    const phone = normalizePhone(parsed.data.phone);
    const email = parsed.data.email;
    if (activeBookings().some((booking) => intervalsOverlap(booking, interval) && (normalizePhone(booking.phone) === phone || sameEmail(booking.email, email)))) {
      throw new RoomBookingError(409, 'GUEST_OVERLAP');
    }
    const booking: FixtureBooking = {
      id: state.takeBookingId(), roomId: room.id, contactName: parsed.data.contactName, phone: parsed.data.phone, email, channel,
      guestCount: parsed.data.guestCount, ...interval, status: 'HELD',
    };
    bookings.push(booking);
    return booking;
  }

  function staffBooking(id: number) {
    expireHolds();
    const booking = bookings.find((item) => item.id === id);
    if (!booking) throw new RoomBookingError(404, 'BOOKING_NOT_FOUND');
    return booking;
  }

  function lookupEmail(token: string) {
    const lookup = lookups.get(token);
    if (!lookup || time() >= lookup.expiresAt) throw new RoomBookingError(401, 'LOOKUP_EXPIRED');
    return lookup.email;
  }

  return {
    getAvailability(date: LocalDate, guestCount: number): RoomAvailability {
      expireHolds();
      const range = dayInterval(date);
      return {
        ...dayFields(date),
        rooms: rooms.filter((room) => room.capacity >= guestCount).map((room) => ({
          ...roomSummary(room),
          busy: roomBlocks(room.id, range).map(({ start, end }) => ({ start, end })),
        })),
      };
    },

    getSchedule(date: LocalDate, guestCount: number): RoomSchedule {
      expireHolds();
      const range = dayInterval(date);
      const visibleRooms = rooms.filter((room) => room.capacity >= guestCount);
      return {
        ...dayFields(date),
        rooms: visibleRooms.map((room) => ({ ...roomSummary(room), blocks: roomBlocks(room.id, range) })),
        contacts: bookings
          .filter((booking) => booking.status === 'HELD' && intervalsOverlap(booking, range))
          .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
          .map((booking) => {
            const room = roomById(booking.roomId)!;
            return {
              bookingId: booking.id, bookingCode: bookingCode(booking.id), roomCode: room.code, roomName: room.name,
              contactName: booking.contactName, phone: booking.phone, start: booking.start, end: booking.end,
            };
          }),
      };
    },

    requestVerification(email: string, purpose: VerificationPurpose): EmailVerification {
      const expiresAt = time() + policy.otpValidityMinutes * minuteMs;
      codes.set(`${purpose}:${email.trim().toLowerCase()}`, { code: fixtureVerificationCode, expiresAt, attempts: 0 });
      return { maskedEmail: maskEmail(email), expiresAt: new Date(expiresAt).toISOString() };
    },

    createOnlineBooking(input: OnlineBookingInput): OnlineBookingResult {
      const consume = verify(input.email, 'ROOM_BOOKING', input.verificationCode);
      const booking = create(input, 'ONLINE');
      consume();
      return { booking: toDto(booking, 'guest'), confirmationEmailSent: !input.email.includes(failingEmailMarker) };
    },

    createStaffBooking(input: StaffBookingInput): RoomBooking {
      return toDto(create(input, 'STAFF_ASSISTED'), 'staff');
    },

    lookupBookings(email: string, verificationCode: string): BookingLookup {
      verify(email, 'BOOKING_LOOKUP', verificationCode)();
      expireHolds();
      const token = `lookup-${nextToken++}`;
      const expiresAt = time() + policy.lookupTokenMinutes * minuteMs;
      lookups.set(token, { email, expiresAt });
      return {
        token,
        expiresAt: new Date(expiresAt).toISOString(),
        bookings: bookings
          .filter((booking) => sameEmail(booking.email, email))
          .sort((a, b) => Date.parse(b.start) - Date.parse(a.start) || b.id - a.id)
          .map((booking) => toDto(booking, 'guest')),
      };
    },

    cancelAsGuest(bookingId: number, token: string): RoomBooking {
      const email = lookupEmail(token);
      expireHolds();
      const booking = bookings.find((item) => item.id === bookingId && sameEmail(item.email, email));
      if (!booking) throw new RoomBookingError(404, 'BOOKING_NOT_FOUND');
      if (!allowedActions(booking, 'guest').includes('CANCEL')) throw new RoomBookingError(409, 'BOOKING_NOT_CANCELLABLE');
      booking.status = 'CANCELLED';
      return toDto(booking, 'guest');
    },

    listBookings(criteria: RoomBookingListCriteria): RoomBookingPage {
      expireHolds();
      return queryRoomBookings(bookings.map((booking) => toDto(booking, 'staff')), criteria);
    },

    getBooking(id: number): RoomBooking {
      return toDto(staffBooking(id), 'staff');
    },

    cancelAsStaff(id: number): RoomBooking {
      const booking = staffBooking(id);
      if (!allowedActions(booking, 'staff').includes('CANCEL')) throw new RoomBookingError(409, 'BOOKING_NOT_CANCELLABLE');
      booking.status = 'CANCELLED';
      return toDto(booking, 'staff');
    },

    markNoShow(id: number): RoomBooking {
      const booking = staffBooking(id);
      if (!allowedActions(booking, 'staff').includes('MARK_NO_SHOW')) throw new RoomBookingError(409, 'BOOKING_NOT_CANCELLABLE');
      booking.status = 'NO_SHOW';
      return toDto(booking, 'staff');
    },
  };
}

export type RoomBookingStore = ReturnType<typeof createRoomBookingStore>;
