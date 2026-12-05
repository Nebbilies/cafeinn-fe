import type { FixtureRental } from '../fixtures/room-bookings.fixture.ts';
import { estimateRentalAmount } from '../fixtures/room-rental-billing.ts';
import { parseTime, toInstant, vietnamMinutes } from '../room-schedule.ts';
import { bookingContactSchema } from '../schemas/room-booking.schema.ts';
import type {
  ReadyBlocker, RentalAction, RentalOrder, RentalSnapshot, RoomRental,
} from '../schemas/room-rental.schema.ts';
import { RoomBookingError } from './room-booking-store.ts';
import {
  bookingCode, minuteMs, orderCode, rentalStatus, type FixtureState,
} from './room-fixture-state.ts';

export type WalkInInput = { roomId: number; expectedCheckoutAt: string; contactName: string; phone: string; guestCount: number };

/**
 * In-memory stand-in for the rental endpoints (docs/study-room-check-in-out.md). It shares its
 * state with the booking store; the real backend remains the authority once endpoints exist.
 */
export function createRoomRentalStore(state: FixtureState) {
  const { policy, rentals, orders, time, nowIso, roomById, expireHolds } = state;

  function findRental(id: number) {
    expireHolds();
    const rental = rentals.find((item) => item.id === id);
    if (!rental) throw new RoomBookingError(404, 'RENTAL_NOT_FOUND');
    return rental;
  }

  function orderOf(rental: FixtureRental): RentalOrder | null {
    const order = orders.find((item) => item.id === rental.orderId);
    if (!order) return null;
    const roomCharge = rentals.filter((item) => order.rentalIds.includes(item.id)).reduce((sum, item) => sum + (item.billing?.amount ?? 0), 0);
    const total = roomCharge + order.itemsAmount;
    return { id: order.id, code: orderCode(order.id), status: order.status, roomCharge, itemsAmount: order.itemsAmount, paidAmount: order.paidAmount, total };
  }

  /** R16: readiness needs a settled source order without pending items. */
  function readyBlockers(rental: FixtureRental): ReadyBlocker[] {
    if (rentalStatus(rental) !== 'CHECKED_OUT') return [];
    const order = orderOf(rental);
    const pendingItems = orders.find((item) => item.id === rental.orderId)?.pendingItems ?? 0;
    return [
      ...(!order || order.paidAmount < order.total ? ['ORDER_UNPAID' as const] : []),
      ...(pendingItems > 0 ? ['ITEMS_PENDING' as const] : []),
    ];
  }

  function allowedActions(rental: FixtureRental): RentalAction[] {
    switch (rentalStatus(rental)) {
      case 'IN_USE': return ['CHECK_OUT'];
      case 'CHECKED_OUT': return ['CHECK_OUT', ...(readyBlockers(rental).length === 0 ? ['CONFIRM_READY' as const] : [])];
      case 'COMPLETED': return [];
    }
  }

  function toDto(rental: FixtureRental): RoomRental {
    const room = roomById(rental.roomId)!;
    const status = rentalStatus(rental);
    return {
      id: rental.id,
      room: { id: room.id, code: room.code, name: room.name },
      booking: rental.bookingId === null ? null : { id: rental.bookingId, code: bookingCode(rental.bookingId) },
      checkInType: rental.bookingId === null ? 'WALK_IN' : 'BOOKED',
      contactName: rental.contactName,
      phone: rental.phone,
      guestCount: rental.guestCount,
      checkedInAt: rental.checkedInAt,
      expectedCheckoutAt: rental.expectedCheckoutAt,
      checkedOutAt: rental.checkedOutAt,
      snapshot: rental.snapshot,
      status,
      endReason: rental.endReason,
      movedFromRentalId: rental.movedFromRentalId,
      movedToRentalId: rental.movedToRentalId,
      overstay: status === 'IN_USE' && time() > Date.parse(rental.expectedCheckoutAt),
      estimatedAmount: status === 'IN_USE'
        ? estimateRentalAmount(rental.snapshot, rental.checkedInAt, rental.expectedCheckoutAt)
        : rental.billing?.amount ?? 0,
      billing: rental.billing,
      order: orderOf(rental),
      readyBlockers: readyBlockers(rental),
      allowedActions: allowedActions(rental),
    };
  }

  /** R1: rate and minimum from the room, block from the configuration, fixed from now on. */
  function snapshotOf(roomId: number): RentalSnapshot {
    const room = roomById(roomId)!;
    return { hourlyRate: room.hourlyRate, minimumDurationMinutes: room.minimumDurationMinutes, roundingBlockMinutes: policy.roundingBlockMinutes };
  }

  /** R4 for a new rental in `roomId` from now until `end`. */
  function assertRoomFree(roomId: number, end: string, exceptBookingId: number | null) {
    const blocker = state.roomBlocker(roomId);
    if (blocker) throw new RoomBookingError(409, blocker);
    if (state.overlapsHeld(roomId, end, exceptBookingId)) throw new RoomBookingError(409, 'SLOT_CONFLICT');
  }

  function assertGuestCount(roomId: number, guestCount: number) {
    if (!Number.isInteger(guestCount) || guestCount < 1) throw new RoomBookingError(400, 'VALIDATION_ERROR');
    if (guestCount > roomById(roomId)!.capacity) throw new RoomBookingError(400, 'CAPACITY_EXCEEDED');
  }

  /** R6: today, inside opening hours, on the 30-minute grid and after the current time. */
  function assertWalkInEnd(expectedCheckoutAt: string) {
    const end = new Date(expectedCheckoutAt);
    const open = parseTime(policy.opensAt);
    const close = parseTime(policy.closesAt);
    const nowMinutes = vietnamMinutes(state.now());
    const endMinutes = (end.getTime() - Date.parse(toInstant(state.today(), 0))) / minuteMs;
    // An end after now and no later than closing time is on today's date.
    if (Number.isNaN(end.getTime()) || nowMinutes < open || nowMinutes >= close
      || end.getTime() <= time() || endMinutes > close || (endMinutes - open) % policy.slotMinutes !== 0) {
      throw new RoomBookingError(400, 'INVALID_TIME_RANGE');
    }
  }

  function startRental(fields: Pick<FixtureRental, 'roomId' | 'bookingId' | 'contactName' | 'phone' | 'guestCount' | 'expectedCheckoutAt'>) {
    const rental: FixtureRental = {
      id: state.takeRentalId(), ...fields, checkedInAt: nowIso(), checkedOutAt: null, snapshot: snapshotOf(fields.roomId),
      endReason: null, billing: null, movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null,
    };
    rentals.push(rental);
    return rental;
  }

  return {
    getRental(id: number): RoomRental {
      return toDto(findRental(id));
    },

    /** R2: check in a held booking inside its window. */
    checkIn(bookingId: number, { guestCount }: { guestCount: number }): RoomRental {
      expireHolds();
      const booking = state.bookings.find((item) => item.id === bookingId);
      if (!booking) throw new RoomBookingError(404, 'BOOKING_NOT_FOUND');
      if (booking.status !== 'HELD' || state.checkInBlocker(booking) === 'TOO_EARLY') throw new RoomBookingError(409, 'CHECK_IN_NOT_ALLOWED');
      assertGuestCount(booking.roomId, guestCount);
      assertRoomFree(booking.roomId, booking.end, booking.id);
      const rental = startRental({
        roomId: booking.roomId, bookingId: booking.id, contactName: booking.contactName, phone: booking.phone, guestCount,
        expectedCheckoutAt: booking.end,
      });
      booking.status = 'CHECKED_IN';
      return toDto(rental);
    },

    /** R6/R7: a guest without a booking takes a free room from now. */
    walkIn(input: WalkInInput): RoomRental {
      expireHolds();
      const parsed = bookingContactSchema({ channel: 'STAFF_ASSISTED', maxGuests: 255 }).safeParse({ ...input, email: '' });
      if (!parsed.success) throw new RoomBookingError(400, 'VALIDATION_ERROR');
      const room = roomById(input.roomId);
      if (!room || room.status !== 'ACTIVE') throw new RoomBookingError(409, 'ROOM_UNAVAILABLE');
      assertGuestCount(room.id, parsed.data.guestCount);
      assertWalkInEnd(input.expectedCheckoutAt);
      const expectedCheckoutAt = new Date(input.expectedCheckoutAt).toISOString();
      assertRoomFree(room.id, expectedCheckoutAt, null);
      return toDto(startRental({
        roomId: room.id, bookingId: null, contactName: parsed.data.contactName, phone: parsed.data.phone,
        guestCount: parsed.data.guestCount, expectedCheckoutAt,
      }));
    },
  };
}

export type RoomRentalStore = ReturnType<typeof createRoomRentalStore>;
