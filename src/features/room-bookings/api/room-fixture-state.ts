import {
  roomBookingFixturePolicy, type FixtureBooking, type FixtureRental, type FixtureRoom,
} from '../fixtures/room-bookings.fixture.ts';
import { vietnamDate } from '../room-schedule.ts';
import type { RoomBookingPolicy } from '../types/room-booking.types.ts';

export type FixtureStateOptions = {
  now: () => Date;
  rooms: FixtureRoom[];
  seed: { bookings: FixtureBooking[]; rentals: FixtureRental[] };
  policy?: RoomBookingPolicy;
};

export const minuteMs = 60_000;
export const bookingCode = (id: number) => `DP${String(id).padStart(3, '0')}`;

/**
 * Mutable in-memory data shared by the fixture booking and rental stores, so that both see the
 * same rooms, bookings and rentals within one browser tab.
 */
export function createFixtureState({ now, rooms, seed, policy = roomBookingFixturePolicy }: FixtureStateOptions) {
  const bookings: FixtureBooking[] = seed.bookings.map((booking) => ({ ...booking }));
  const rentals: FixtureRental[] = seed.rentals.map((rental) => ({ ...rental }));
  let nextBookingId = Math.max(0, ...bookings.map((booking) => booking.id)) + 1;

  const time = () => now().getTime();

  return {
    now,
    rooms,
    policy,
    bookings,
    rentals,
    time,
    today: () => vietnamDate(now()),
    roomById: (id: number) => rooms.find((room) => room.id === id),
    takeBookingId: () => nextBookingId++,
    activeBookings: () => bookings.filter((booking) => booking.status === 'HELD' || booking.status === 'CHECKED_IN'),

    /** Lazy hold expiry: an unattended hold becomes NO_SHOW after the grace period. */
    expireHolds() {
      for (const booking of bookings) {
        if (booking.status === 'HELD' && time() >= Date.parse(booking.start) + policy.holdExpiryMinutes * minuteMs) booking.status = 'NO_SHOW';
      }
    },
  };
}

export type FixtureState = ReturnType<typeof createFixtureState>;
