import { ApiError } from '../../../shared/api/api-error.ts';
import {
  failingEmailMarker, fixtureVerificationCode, type FixtureBooking,
} from '../fixtures/room-bookings.fixture.ts';
import { billRental } from '../fixtures/room-rental-billing.ts';
import { queryRoomBookings } from '../room-booking-list.ts';
import {
  bookingWindow, daySlots, formatTime, intervalsOverlap, isDateInWindow, isLocalDate, parseTime, toInstant, vietnamDate, vietnamMinutes,
  type Interval, type LocalDate,
} from '../room-schedule.ts';
import {
  bookingContactSchema, normalizePhone, roomBookingStatuses,
  type BookingAction, type BookingLookup, type EmailChallenge, type ManagementAccess, type OnlineBookingResult,
  type BusyInterval, type CreatedRoomBooking, type GuestBooking, type OnlineBooking, type RoomAvailability, type RoomBooking, type RoomBookingPage, type RoomSchedule,
} from '../schemas/room-booking.schema.ts';
import type { MoveTargetReason, ReadyBlocker } from '../schemas/room-rental.schema.ts';
import type {
  AvailabilityCriteria, OnlineBookingInput, RoomBookingListCriteria, StaffBookingInput,
} from '../types/room-booking.types.ts';
import { roomBookingSorts } from '../types/room-booking.types.ts';
import {
  bookingCode, createFixtureState, minuteMs, rentalStatus, type FixtureState, type FixtureStateOptions,
} from './room-fixture-state.ts';

const bookingEstimateNote = 'Advisory estimate only: the room minimum duration is the billing floor, and the final price is locked when the guest checks in.';

const roomCodeCollator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

type RoomBookingErrorDetails = { reason?: MoveTargetReason; readyBlockers?: ReadyBlocker[] };

/**
 * API error carrying the stable code. `reason` accompanies `MOVE_TARGET_UNAVAILABLE` and
 * `readyBlockers` `ROOM_NOT_READY_TO_CONFIRM`; both sit in `details`, where the HTTP client puts the
 * backend's error object, so one reader serves both modes (N9).
 */
export class RoomBookingError extends ApiError {
  declare readonly details: RoomBookingErrorDetails;

  constructor(status: number, code: string, details: RoomBookingErrorDetails = {}) {
    super(status, code, details);
  }
}

type Audience = 'guest' | 'staff';

const sameEmail = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * In-memory stand-in for the booking backend. It applies the specification's rules so the UI
 * can be exercised end to end; the real backend remains the authority once endpoints exist.
 */
export function createRoomBookingStore(options: FixtureStateOptions | FixtureState) {
  const state = 'expireHolds' in options ? options : createFixtureState(options);
  const { rooms, policy, bookings, rentals, time, today, roomById, activeBookings, expireHolds } = state;
  // One row per issued challenge; the code travels by email in the real system and is `fixtureVerificationCode` here.
  const challenges = new Map<string, { email: string; code: string; expiresAt: number; attempts: number; used: boolean }>();
  const lastIssued = new Map<string, number>();
  const tokens = new Map<string, { email: string; expiresAt: number }>();
  let nextChallenge = 1;
  let nextToken = 1;

  const window = () => bookingWindow(today(), policy.bookingHorizonDays);

  /** The staff actions the server would accept now (B3, B11). */
  function allowedActions(booking: FixtureBooking): BookingAction[] {
    if (booking.status !== 'HELD') return [];
    const start = Date.parse(booking.start);
    return [
      ...(state.checkInBlocker(booking) === null ? ['CHECK_IN' as const] : []),
      'CANCEL',
      // B11: only once the hold grace has run out; the sweep then releases the room by itself.
      ...(time() >= start + policy.holdExpiryMinutes * minuteMs ? ['MARK_NO_SHOW' as const] : []),
    ];
  }

  /** The staff booking of `GET /bookings`: flat room fields, no price (B2). */
  function toDto(booking: FixtureBooking): RoomBooking {
    const room = roomById(booking.roomId)!;
    const rental = state.latestRental(booking.id);
    return {
      id: booking.id,
      bookingCode: bookingCode(booking.id),
      roomId: room.id,
      roomCode: room.code,
      roomName: room.name,
      contactName: booking.contactName,
      phone: booking.phone,
      email: booking.email,
      channel: booking.channel,
      guestCount: booking.guestCount,
      status: booking.status,
      allowedActions: allowedActions(booking),
      expectedCheckinAt: booking.start,
      expectedCheckoutAt: booking.end,
      createdAt: createdAt(booking),
      checkInBlocker: state.checkInBlocker(booking),
      rental: rental ? { id: rental.id, status: rentalStatus(rental) } : null,
    };
  }

  const createdAt = (booking: FixtureBooking) => booking.createdAt ?? new Date(Date.parse(booking.start) - 24 * 60 * minuteMs).toISOString();
  const cancellationDeadline = (booking: FixtureBooking) => Date.parse(booking.start) - policy.guestCancelDeadlineMinutes * minuteMs;

  /** What a guest sees (K6): no id, contact or actions. */
  function toGuestDto(booking: FixtureBooking): GuestBooking {
    const room = roomById(booking.roomId)!;
    return {
      bookingCode: bookingCode(booking.id),
      roomId: room.id,
      roomCode: room.code,
      roomName: room.name,
      guestCount: booking.guestCount,
      status: booking.status,
      expectedCheckinAt: booking.start,
      expectedCheckoutAt: booking.end,
      cancellationDeadlineAt: new Date(cancellationDeadline(booking)).toISOString(),
      createdAt: createdAt(booking),
    };
  }

  function toReceipt(booking: FixtureBooking): OnlineBooking {
    return { ...toGuestDto(booking), id: booking.id, channel: booking.channel, estimate: estimateOf(booking.roomId, booking.start, booking.end), estimateNote: bookingEstimateNote };
  }

  /** The advisory estimate of a stay (B4): the room minimum is the billing floor and the price is locked at check-in. */
  function estimateOf(roomId: number, start: string, end: string) {
    const room = roomById(roomId)!;
    const billing = billRental({
      checkedInAt: start, checkedOutAt: end, endReason: 'CHECKED_OUT',
      snapshot: { hourlyRate: room.hourlyRate, minimumDurationMinutes: room.minimumDurationMinutes, roundingBlockMinutes: policy.roundingBlockMinutes },
    });
    return { amount: billing.amount, billableMinutes: billing.billableMinutes, roundingMinutes: policy.roundingBlockMinutes, minimumDurationMinutes: room.minimumDurationMinutes, estimated: true as const };
  }

  const dayInterval = (date: LocalDate): Interval => ({ start: toInstant(date, 0), end: toInstant(date, 24 * 60) });

  /** Stays that occupy a room on the day, for the staff calendar. A checked-in booking appears once, as its rental (R18). */
  function busyIntervals(roomId: number, range: Interval): BusyInterval[] {
    const held = bookings.filter((booking) => booking.roomId === roomId && booking.status === 'HELD' && intervalsOverlap(booking, range)).map((booking): BusyInterval => ({
      kind: 'BOOKING', status: 'HELD', bookingId: booking.id, bookingCode: bookingCode(booking.id), startsAt: booking.start, endsAt: booking.end,
      contactName: booking.contactName, phone: booking.phone,
    }));
    const rented = rentals.filter((rental) => rental.roomId === roomId).flatMap((rental): BusyInterval[] => {
      const interval = state.rentalInterval(rental);
      if (!interval || !intervalsOverlap(interval, range)) return [];
      return [{
        kind: 'RENTAL', status: rentalStatus(rental) === 'IN_USE' ? 'IN_USE' : 'AWAITING_READY', rentalId: rental.id,
        ...(rental.bookingId === null ? {} : { bookingId: rental.bookingId, bookingCode: bookingCode(rental.bookingId) }),
        startsAt: interval.start, endsAt: interval.end, contactName: rental.contactName, phone: rental.phone,
      }];
    });
    return [...held, ...rented].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }

  const invalid = () => new RoomBookingError(400, 'INVALID_INPUT');

  /** Reads and checks the request of an availability calendar (V1); a refusal changes nothing. */
  function readAvailabilityCriteria(criteria: AvailabilityCriteria, audience: Audience) {
    const { date, guestCount, page = 1, pageSize = 50, window: requested = null } = criteria;
    const whole = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
    if (!isLocalDate(date) || !whole(guestCount, 1, 255) || !whole(page, 1, 2_000_000) || !whole(pageSize, 1, 50)) throw invalid();
    if (audience === 'guest' && date < today()) throw invalid();
    if (requested === null) return { date, guestCount, page, pageSize, window: null };
    const open = parseTime(policy.opensAt);
    const start = parseTime(requested.startTime);
    const end = parseTime(requested.endTime);
    const aligned = (minutes: number) => (minutes - open) % policy.slotMinutes === 0;
    if (!(start >= open) || !(end <= parseTime(policy.closesAt)) || !(start < end) || !aligned(start) || !aligned(end)) throw invalid();
    const range = { start: toInstant(date, start), end: toInstant(date, end) };
    if (audience === 'guest' && Date.parse(range.start) < time()) throw invalid();
    return { date, guestCount, page, pageSize, window: { ...requested, startsAt: range.start, endsAt: range.end, minutes: end - start } };
  }

  /** One page of active rooms that seat the party, each with its half-hour cells; the staff calendar adds the stays. */
  function availabilityPage(criteria: AvailabilityCriteria, audience: Audience) {
    expireHolds();
    const { date, guestCount, page, pageSize, window: range } = readAvailabilityCriteria(criteria, audience);
    const day = dayInterval(date);
    const matching = rooms
      .filter((room) => room.status === 'ACTIVE' && room.capacity >= guestCount)
      .sort((a, b) => roomCodeCollator.compare(a.code, b.code) || a.id - b.id);
    const offset = (page - 1) * pageSize;
    const items = matching.slice(offset, offset + pageSize).map((room) => {
      const occupied = state.occupiedIntervals(room.id);
      const slotsOfDay = daySlots(policy).map((slot) => {
        const cell = { start: toInstant(date, slot.startMinutes), end: toInstant(date, slot.endMinutes) };
        // Guests only look forward; the staff calendar also reviews cells that have passed.
        const available = !occupied.some((interval) => intervalsOverlap(cell, interval)) && (audience === 'staff' || Date.parse(cell.start) >= time());
        return { startTime: slot.label, endTime: formatTime(slot.endMinutes), startsAt: cell.start, endsAt: cell.end, available };
      });
      const estimate = range === null ? null : estimateOf(room.id, range.startsAt, range.endsAt);
      return {
        id: room.id, code: room.code, name: room.name, capacity: room.capacity, hourlyRate: room.hourlyRate,
        minimumDurationMinutes: room.minimumDurationMinutes, amenities: room.amenities, roundingMinutes: policy.roundingBlockMinutes,
        slots: slotsOfDay, estimate, ...(audience === 'staff' ? { busyIntervals: busyIntervals(room.id, day) } : {}),
      };
    });
    return {
      items,
      pagination: { page, pageSize, totalItems: matching.length, totalPages: Math.ceil(matching.length / pageSize) },
      date, timeZone: 'Asia/Ho_Chi_Minh' as const, opensAt: policy.opensAt, closesAt: policy.closesAt, slotMinutes: policy.slotMinutes,
      bookingWindow: window(),
      window: range === null ? null : { startTime: range.startTime, endTime: range.endTime, startsAt: range.startsAt, endsAt: range.endsAt },
      advisoryNote: 'Availability is advisory: a study room is confirmed only when the booking is created.',
      emptyMessage: matching.length === 0 ? 'No study rooms match these filters. Change the date, guest count, amenities, window, or sort and try again.' : null,
    };
  }

  /** Checks a challenge and its code (K1). The row is consumed only by the caller, once its write succeeded (K2). */
  function verify(email: string, challenge: string, code: string) {
    const entry = challenges.get(challenge);
    if (!entry || entry.used || !sameEmail(entry.email, email)) throw new RoomBookingError(400, 'VERIFICATION_INVALID');
    if (time() >= entry.expiresAt) throw new RoomBookingError(400, 'VERIFICATION_EXPIRED');
    if (entry.attempts >= policy.otpMaxAttempts) throw new RoomBookingError(400, 'VERIFICATION_INVALID');
    if (code.trim() !== entry.code) {
      entry.attempts += 1;
      throw new RoomBookingError(400, 'VERIFICATION_INVALID');
    }
    return () => { entry.used = true; };
  }

  /**
   * Re-checks room, time and both conflict rules, then holds the room (one "transaction"). Online bookings must
   * start in the future inside the booking window; staff may record a stay that already started (B6).
   * A stay shorter than the room minimum is allowed: billing uses the minimum (B10).
   */
  function create(input: Omit<StaffBookingInput, 'date' | 'startTime' | 'endTime'> & { start: string; end: string }, channel: FixtureBooking['channel']): FixtureBooking {
    expireHolds();
    const parsed = bookingContactSchema({ channel, maxGuests: 255 }).safeParse({ ...input, email: input.email ?? '' });
    if (!parsed.success) throw invalid();
    const start = new Date(input.start);
    const end = new Date(input.end);
    const date = vietnamDate(start);
    const startMinutes = vietnamMinutes(start);
    const endMinutes = (end.getTime() - Date.parse(toInstant(date, 0))) / minuteMs;
    const open = parseTime(policy.opensAt);
    const close = parseTime(policy.closesAt);
    const aligned = (minutes: number) => (minutes - open) % policy.slotMinutes === 0;
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || !(startMinutes < endMinutes) || startMinutes < open || endMinutes > close || !aligned(startMinutes) || !aligned(endMinutes)) throw invalid();
    if (channel === 'ONLINE' && (start.getTime() < time() || !isDateInWindow(date, window()))) throw invalid();
    const room = rooms.find((item) => item.id === input.roomId);
    if (!room) throw new RoomBookingError(404, 'ROOM_NOT_FOUND');
    if (room.status !== 'ACTIVE') throw new RoomBookingError(422, 'ROOM_UNAVAILABLE');
    if (input.guestCount > room.capacity) throw new RoomBookingError(409, 'ROOM_CAPACITY_EXCEEDED');
    const interval = { start: start.toISOString(), end: end.toISOString() };
    if (state.occupiedIntervals(room.id).some((busy) => intervalsOverlap(busy, interval))) throw new RoomBookingError(409, 'BOOKING_SLOT_TAKEN');
    const phone = normalizePhone(parsed.data.phone);
    const email = parsed.data.email;
    if (activeBookings().some((booking) => intervalsOverlap(booking, interval) && (normalizePhone(booking.phone) === phone || sameEmail(booking.email, email)))) {
      throw new RoomBookingError(409, 'CUSTOMER_BOOKING_CONFLICT');
    }
    const booking: FixtureBooking = {
      id: state.takeBookingId(), roomId: room.id, contactName: parsed.data.contactName, phone: parsed.data.phone, email, channel,
      guestCount: parsed.data.guestCount, ...interval, status: 'HELD', createdAt: new Date(time()).toISOString(),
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

  function tokenEmail(token: string) {
    const entry = tokens.get(token);
    if (!entry || time() >= entry.expiresAt) throw new RoomBookingError(401, 'BOOKING_ACCESS_REQUIRED');
    return entry.email;
  }

  return {
    /** GET /public/rooms/availability?date&guestCount&page&pageSize[&startTime&endTime] */
    getAvailability(criteria: AvailabilityCriteria): RoomAvailability {
      return availabilityPage(criteria, 'guest') as RoomAvailability;
    },

    /** GET /rooms/availability?…: the same calendar with the stays that occupy each room (rooms.manage or sales.manage). */
    getSchedule(criteria: AvailabilityCriteria): RoomSchedule {
      return availabilityPage(criteria, 'staff') as RoomSchedule;
    },

    /** POST /public/room-bookings/verification { email } → 202 (K1, K7) */
    requestVerification(email: string): EmailChallenge {
      const address = email.trim().toLowerCase();
      if (!bookingContactSchema({ channel: 'ONLINE', maxGuests: 255 }).shape.email.safeParse(address).success) throw invalid();
      const last = lastIssued.get(address);
      if (last !== undefined && time() < last + policy.verificationCooldownSeconds * 1000) throw new RoomBookingError(429, 'RATE_LIMITED');
      lastIssued.set(address, time());
      const id = nextChallenge++;
      const expiresAt = time() + policy.otpValidityMinutes * minuteMs;
      const challenge = `${id}.${id.toString(16).padStart(64, '0')}`;
      challenges.set(challenge, { email: address, code: fixtureVerificationCode, expiresAt, attempts: 0, used: false });
      return {
        challenge,
        expiresAt: new Date(expiresAt).toISOString(),
        conditions: { holdGraceMinutes: policy.holdExpiryMinutes, cancellationDeadlineMinutes: policy.guestCancelDeadlineMinutes },
      };
    },

    /** POST /public/room-bookings → 201 { booking, deliveryStatus }: verifies, holds the room and consumes the code atomically (K2, K3). */
    createOnlineBooking(input: OnlineBookingInput): OnlineBookingResult {
      const { challenge, code, date, startTime, endTime, ...rest } = input;
      const start = parseTime(startTime);
      const end = parseTime(endTime);
      if (!isLocalDate(date) || !Number.isFinite(start) || !Number.isFinite(end)) throw invalid();
      const consume = verify(input.email, challenge, code);
      const booking = create({ ...rest, start: toInstant(date, start), end: toInstant(date, end) }, 'ONLINE');
      consume();
      return { booking: toReceipt(booking), deliveryStatus: input.email.includes(failingEmailMarker) ? 'FAILED' : 'SENT' };
    },

    /** POST /public/room-bookings/management { email, challenge, code } → { accessToken, expiresAt } (K4) */
    exchangeManagementToken(input: { email: string; challenge: string; code: string }): ManagementAccess {
      verify(input.email, input.challenge, input.code)();
      const accessToken = `management-${nextToken++}`;
      const expiresAt = time() + policy.lookupTokenMinutes * minuteMs;
      tokens.set(accessToken, { email: input.email.trim().toLowerCase(), expiresAt });
      return { accessToken, expiresAt: new Date(expiresAt).toISOString() };
    },

    /** POST /public/room-bookings/lookup (Bearer): the bookings of the verified address, oldest start first. */
    lookupBookings(accessToken: string): BookingLookup {
      const email = tokenEmail(accessToken);
      expireHolds();
      return {
        email,
        bookings: bookings
          .filter((booking) => sameEmail(booking.email, email))
          .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id - b.id)
          .map(toGuestDto),
      };
    },

    /** POST /public/room-bookings/cancel { bookingCode } (Bearer): strictly before the deadline (K5); a repeat returns the stored result. */
    cancelAsGuest(selector: { bookingCode?: string; bookingId?: number }, accessToken: string): GuestBooking {
      const email = tokenEmail(accessToken);
      const { bookingCode: codeValue, bookingId } = selector ?? {};
      if ((codeValue === undefined) === (bookingId === undefined)) throw invalid();
      const id = codeValue !== undefined
        ? (/^DP\d{3,}$/.test(codeValue) && bookingCode(Number(codeValue.slice(2))) === codeValue ? Number(codeValue.slice(2)) : null)
        : (Number.isInteger(bookingId) && bookingId! >= 1 ? bookingId! : null);
      if (id === null) throw invalid();
      expireHolds();
      const booking = bookings.find((item) => item.id === id && sameEmail(item.email, email));
      if (!booking) throw new RoomBookingError(404, 'BOOKING_NOT_FOUND');
      if (booking.status === 'CANCELLED') return toGuestDto(booking);
      if (booking.status !== 'HELD' || time() >= cancellationDeadline(booking)) throw new RoomBookingError(409, 'BOOKING_NOT_CANCELLABLE');
      booking.status = 'CANCELLED';
      return toGuestDto(booking);
    },

    /** POST /bookings */
    createStaffBooking(input: StaffBookingInput): CreatedRoomBooking {
      const { date, startTime, endTime, ...rest } = input;
      const start = parseTime(startTime);
      const end = parseTime(endTime);
      if (!isLocalDate(date) || !Number.isFinite(start) || !Number.isFinite(end)) throw invalid();
      const booking = create({ ...rest, start: toInstant(date, start), end: toInstant(date, end) }, 'STAFF_ASSISTED');
      return { ...toDto(booking), estimate: estimateOf(booking.roomId, booking.start, booking.end), estimateNote: bookingEstimateNote };
    },

    /** GET /bookings?page&pageSize&search&status&roomId&sort (B13, B14) */
    listBookings(criteria: RoomBookingListCriteria): RoomBookingPage {
      const whole = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
      if (!whole(criteria.page, 1, 2_000_000) || !whole(criteria.pageSize, 1, 50) || typeof criteria.search !== 'string' || criteria.search.trim().length > 100
        || !(roomBookingSorts as readonly string[]).includes(criteria.sort) || (criteria.status !== null && !(roomBookingStatuses as readonly string[]).includes(criteria.status))
        || (criteria.roomId !== null && !whole(criteria.roomId, 1, 2_147_483_647))) throw invalid();
      expireHolds();
      return queryRoomBookings(bookings.map(toDto), criteria);
    },

    getBooking(id: number): RoomBooking {
      return toDto(staffBooking(id));
    },

    /** POST /bookings/:id/cancel: the reason is mandatory (B7); a booking that is already cancelled answers as it is. */
    cancelAsStaff(id: number, input: { reason: string }): RoomBooking {
      const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
      if (reason.length < 1 || reason.length > 255) throw invalid();
      const booking = staffBooking(id);
      if (booking.status === 'CANCELLED') return toDto(booking);
      if (!allowedActions(booking).includes('CANCEL')) throw new RoomBookingError(409, 'BOOKING_NOT_CANCELLABLE');
      booking.status = 'CANCELLED';
      booking.cancelReason = reason;
      return toDto(booking);
    },

    markNoShow(id: number): RoomBooking {
      const booking = staffBooking(id);
      if (!allowedActions(booking).includes('MARK_NO_SHOW')) throw new RoomBookingError(409, 'BOOKING_NOT_CANCELLABLE');
      booking.status = 'NO_SHOW';
      return toDto(booking);
    },
  };
}

export type RoomBookingStore = ReturnType<typeof createRoomBookingStore>;
