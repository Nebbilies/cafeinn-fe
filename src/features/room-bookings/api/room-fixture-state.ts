import {
  roomBookingFixturePolicy, type FixtureBooking, type FixtureOrder, type FixtureRental, type FixtureRoom,
} from '../fixtures/room-bookings.fixture.ts';
import { intervalsOverlap, toInstant, vietnamDate, vietnamMinutes, type Interval } from '../room-schedule.ts';
import { bookingCode } from '../room-booking-list.ts';
import type { CheckInBlocker, RoomRentalStatus } from '../schemas/room-rental.schema.ts';
import type { RoomBookingPolicy } from '../types/room-booking.types.ts';

export type FixtureStateOptions = {
  now: () => Date;
  rooms: FixtureRoom[];
  seed: { bookings: FixtureBooking[]; rentals: FixtureRental[]; orders?: FixtureOrder[] };
  policy?: RoomBookingPolicy;
  /** Who acts now; the fixture backend reads it from the signed-in session. */
  account?: () => FixtureAccount;
};

/** The staff member a write records as its actor. */
export type FixtureAccount = { id: number; name: string };

/** The actor when no one is signed in, which happens only in tests. */
export const demoAccount: FixtureAccount = { id: 1, name: 'Lê Thu Trang' };

/** Why a room cannot take a new rental right now (R4), apart from held bookings. */
export type RoomBlocker = 'ROOM_UNAVAILABLE' | 'ROOM_OCCUPIED' | 'ROOM_NOT_READY';

export const minuteMs = 60_000;
export { bookingCode };
export const orderCode = (id: number) => `DH${String(id).padStart(3, '0')}`;

/** Payment state of an order as the order and rental DTOs show it (BL-060, docs/payment-and-receipts.md). */
export type FixturePaymentState = 'UNPAID' | 'AWAITING_BANK' | 'NEEDS_RECONCILIATION' | 'PAID' | 'CANCELLED';
/** Why an order cannot change while money is in flight (P17); null when it can. */
export type FixturePaymentLock = 'PAYMENT_PENDING' | 'PAYMENT_NEEDS_RECONCILIATION' | null;

/**
 * Payment resolvers that the order and rental stores read. The defaults derive the state from the
 * order status alone; the payments fixture replaces them when the backend composes its stores, so
 * neither store imports the payments feature.
 */
export type FixturePaymentResolvers = {
  stateOf: (order: FixtureOrder) => FixturePaymentState;
  lockOf: (orderId: number) => FixturePaymentLock;
  /** BL-062: completed refunds of the order and what can still be requested (F2, F16). */
  refundsOf: (orderId: number) => { refunded: number; refundable: number };
};

/**
 * The open cashier shift as the rental store needs it (BL-063 S13). The default, always open, lets the
 * room stores work alone; the POS fixture state connects the real shift state.
 */
export type FixtureShiftResolvers = { isOpen: () => boolean; currentId: () => number | null };

export const statusPaymentState = (order: FixtureOrder): FixturePaymentState => (order.status === 'OPEN' ? 'UNPAID' : order.status);

const nextIdAfter = (items: { id: number }[]) => Math.max(0, ...items.map((item) => item.id)) + 1;

export function rentalStatus(rental: FixtureRental): RoomRentalStatus {
  if (rental.checkedOutAt === null) return 'IN_USE';
  return rental.readyConfirmedAt === null ? 'CHECKED_OUT' : 'COMPLETED';
}

/**
 * Mutable in-memory data shared by the fixture booking and rental stores, so that both see the
 * same rooms, bookings, rentals and orders within one browser tab.
 */
export function createFixtureState({ now, rooms, seed, policy = roomBookingFixturePolicy, account = () => demoAccount }: FixtureStateOptions) {
  const bookings: FixtureBooking[] = seed.bookings.map((booking) => ({ ...booking }));
  const rentals: FixtureRental[] = seed.rentals.map((rental) => ({ ...rental }));
  const orders: FixtureOrder[] = (seed.orders ?? []).map((order) => ({ ...order, rentalIds: [...order.rentalIds] }));
  let nextBookingId = nextIdAfter(bookings);
  let nextRentalId = nextIdAfter(rentals);
  let nextOrderId = nextIdAfter(orders);

  const time = () => now().getTime();
  const nowIso = () => now().toISOString();
  const today = () => vietnamDate(now());
  /** Rooms the study-room store deleted: out of every list, but old bookings and rentals still name them. */
  const deletedRooms: FixtureRoom[] = [];
  const roomById = (id: number) => rooms.find((room) => room.id === id) ?? deletedRooms.find((room) => room.id === id);

  /** End of the 30-minute cell that contains the current time. */
  function currentCellEnd() {
    const slot = policy.slotMinutes;
    return toInstant(today(), Math.floor(vietnamMinutes(now()) / slot) * slot + slot);
  }

  const later = (a: string, b: string) => (Date.parse(a) >= Date.parse(b) ? a : b);

  /** R18: time a rental keeps its room busy; null once the room was confirmed ready. */
  function rentalInterval(rental: FixtureRental): Interval | null {
    switch (rentalStatus(rental)) {
      case 'IN_USE': return { start: rental.checkedInAt, end: later(rental.expectedCheckoutAt, nowIso()) };
      case 'CHECKED_OUT': return { start: rental.checkedInAt, end: later(rental.checkedOutAt!, currentCellEnd()) };
      case 'COMPLETED': return null;
    }
  }

  const heldBookings = () => bookings.filter((booking) => booking.status === 'HELD');

  /** R4: maintenance, a guest still inside, or a room not yet confirmed ready. */
  function roomBlocker(roomId: number): RoomBlocker | null {
    const room = roomById(roomId);
    if (room?.status !== 'ACTIVE') return 'ROOM_UNAVAILABLE';
    const live = new Set(rentals.filter((rental) => rental.roomId === roomId).map(rentalStatus));
    if (live.has('IN_USE')) return 'ROOM_OCCUPIED';
    if (live.has('CHECKED_OUT')) return 'ROOM_NOT_READY';
    return null;
  }

  /** R4: `[now, end)` must not overlap another held booking of the room. */
  function overlapsHeld(roomId: number, end: string, exceptBookingId: number | null = null) {
    const interval = { start: nowIso(), end };
    return heldBookings().some((booking) => booking.roomId === roomId && booking.id !== exceptBookingId && intervalsOverlap(booking, interval));
  }

  const payment: FixturePaymentResolvers = { stateOf: statusPaymentState, lockOf: () => null, refundsOf: () => ({ refunded: 0, refundable: 0 }) };
  const shift: FixtureShiftResolvers = { isOpen: () => true, currentId: () => null };

  return {
    now,
    account,
    rooms,
    deletedRooms,
    payment,
    shift,
    policy,
    bookings,
    rentals,
    orders,
    time,
    nowIso,
    today,
    roomById,
    takeBookingId: () => nextBookingId++,
    takeRentalId: () => nextRentalId++,
    takeOrderId: () => nextOrderId++,
    activeBookings: () => bookings.filter((booking) => booking.status === 'HELD' || booking.status === 'CHECKED_IN'),
    heldBookings,
    rentalInterval,
    roomBlocker,
    overlapsHeld,

    /** Lazy hold expiry: an unattended hold becomes NO_SHOW after the grace period. */
    expireHolds() {
      for (const booking of bookings) {
        if (booking.status === 'HELD' && time() >= Date.parse(booking.start) + policy.holdExpiryMinutes * minuteMs + policy.holdSweepSeconds * 1000) booking.status = 'NO_SHOW';
      }
    },

    /**
     * R3/R4/R4a: why a held booking cannot be checked in now. The window comes first, so a
     * booking for a later day never reports the room's current state.
     */
    checkInBlocker(booking: FixtureBooking): CheckInBlocker | null {
      if (booking.status !== 'HELD') return null;
      if (time() < Date.parse(booking.start) - policy.checkInEarlyMinutes * minuteMs) return 'TOO_EARLY';
      return roomBlocker(booking.roomId) ?? (overlapsHeld(booking.roomId, booking.end, booking.id) ? 'SLOT_CONFLICT' : null);
    },

    /** The booking's latest rental (a transfer adds rentals to the same booking). */
    latestRental(bookingId: number) {
      return rentals.filter((rental) => rental.bookingId === bookingId).sort((a, b) => b.id - a.id)[0];
    },

    /** Busy intervals of a room for availability, conflicts and the staff grid. */
    occupiedIntervals(roomId: number): Interval[] {
      return [
        ...heldBookings().filter((booking) => booking.roomId === roomId),
        ...rentals.filter((rental) => rental.roomId === roomId).map(rentalInterval).filter((interval) => interval !== null),
      ];
    },
  };
}

export type FixtureState = ReturnType<typeof createFixtureState>;
