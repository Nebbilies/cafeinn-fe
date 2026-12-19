import { studyRoomFixtures } from '../../study-rooms/index.ts';
import { billRental } from './room-rental-billing.ts';
import { addDays, parseTime, toInstant, vietnamDate, vietnamMinutes } from '../room-schedule.ts';
import type { BookingChannel, RoomBookingStatus } from '../schemas/room-booking.schema.ts';
import type { RentalBilling, RentalEndReason, RentalSnapshot } from '../schemas/room-rental.schema.ts';
import type { RoomBookingPolicy } from '../types/room-booking.types.ts';

/**
 * Temporary business values. The backend owns every one of them; they are collected here so
 * they can be replaced in one place. See "Backend gaps" in docs/study-room-booking.md.
 */
export const roomBookingFixturePolicy: RoomBookingPolicy = {
  opensAt: '07:00',
  closesAt: '23:00',
  slotMinutes: 30,
  bookingHorizonDays: 7,
  guestCancelDeadlineMinutes: 360,
  holdExpiryMinutes: 45,
  holdSweepSeconds: 30,
  verificationCooldownSeconds: 60,
  otpValidityMinutes: 10,
  otpMaxAttempts: 5,
  lookupTokenMinutes: 15,
  defaultMinimumDurationMinutes: 60,
  checkInEarlyMinutes: 15,
  roundingBlockMinutes: 15,
};

/** Every fixture verification code is accepted only when it equals this value. */
export const fixtureVerificationCode = '123456';
/** Addresses containing this marker simulate a failed confirmation email (UC-031 A20). */
export const failingEmailMarker = 'fail-email';

export type FixtureRoom = {
  id: number; code: string; name: string; capacity: number; hourlyRate: number;
  minimumDurationMinutes: number; amenities: string | null; status: 'ACTIVE' | 'MAINTENANCE'; createdAt: string; updatedAt: string;
};

export type FixtureBooking = {
  id: number; roomId: number; contactName: string; phone: string; email: string | null;
  channel: BookingChannel; guestCount: number; start: string; end: string; status: RoomBookingStatus;
  /** Why staff cancelled it (B7), or maintenance did (L7); unset for older records. */
  cancelReason?: string;
  /** Unset for seed records, which read as created a day before their start. */
  createdAt?: string;
};

/**
 * Rental (LUOT_THUE_PHONG) created by check-in or walk-in (BL-057). The status is derived:
 * no `checkedOutAt` → IN_USE, `readyConfirmedAt` → COMPLETED, otherwise CHECKED_OUT.
 */
export type FixtureRental = {
  id: number; roomId: number; bookingId: number | null; contactName: string; phone: string; guestCount: number;
  checkedInAt: string; expectedCheckoutAt: string; checkedOutAt: string | null;
  snapshot: RentalSnapshot; endReason: RentalEndReason | null; billing: RentalBilling | null;
  movedFromRentalId: number | null; movedToRentalId: number | null; orderId: number | null; readyConfirmedAt: string | null;
};

/**
 * Order (DON_HANG). `rentalIds` are the rentals whose room charge is on this order. Lines live in
 * the orders fixture (BL-058), which rewrites `itemsAmount` and `pendingItems` as their summary
 * after every change; payment belongs to BL-060. The optional fields are set by the POS; an order
 * without them was created by checkout or transfer for its first rental (BL-057).
 */
export type FixtureOrder = {
  id: number; rentalIds: number[]; status: 'OPEN' | 'PAID' | 'CANCELLED';
  itemsAmount: number; pendingItems: number; paidAmount: number;
  serviceType?: 'DINE_IN' | 'STUDY_ROOM' | 'TAKEAWAY'; tableId?: number | null; serviceRentalId?: number | null;
  createdAt?: string; shiftId?: number | null; tableVisitId?: number;
};

/** When the seeded rooms were "created"; the backend stamps `createdAt` and `updatedAt` on every room. */
export const fixtureRoomsCreatedAt = '2026-01-01T00:00:00.000Z';

/** BL-054 rooms with the backend fields: minimum duration, amenities and timestamps. */
export function fixtureRooms(policy: RoomBookingPolicy = roomBookingFixturePolicy): FixtureRoom[] {
  return studyRoomFixtures.map(({ id, code, name, capacity, hourlyRate, amenities, status }) => ({
    id, code, name, capacity, hourlyRate, amenities, status, minimumDurationMinutes: policy.defaultMinimumDurationMinutes,
    createdAt: fixtureRoomsCreatedAt, updatedAt: fixtureRoomsCreatedAt,
  }));
}

type SampleRow = [dayOffset: number, roomId: number, start: string, end: string, status: RoomBookingStatus, name: string, phone: string, email: string | null, guests: number, channel: BookingChannel];

// Names and times follow the BH08Bookings sample (Figma 8900:979), placed relative to today.
const sampleRows: SampleRow[] = [
  [0, 1, '14:00', '16:00', 'HELD', 'Nguyễn Minh Anh', '090 123 4567', 'minhanh@example.com', 4, 'ONLINE'],
  [-1, 5, '16:00', '18:00', 'NO_SHOW', 'Trần An', '091 234 5678', 'tran.an@example.com', 6, 'ONLINE'],
  [-2, 1, '14:00', '16:00', 'CANCELLED', 'Lê Hoài Nam', '093 345 6789', null, 3, 'STAFF_ASSISTED'],
  [1, 2, '09:00', '11:00', 'HELD', 'Phạm Thu Hà', '094 456 7890', 'thuha@example.com', 2, 'ONLINE'],
  [1, 5, '16:00', '18:00', 'HELD', 'Vũ Minh Anh', '096 567 8901', null, 4, 'STAFF_ASSISTED'],
  [2, 1, '14:00', '16:00', 'HELD', 'Đỗ Quang Huy', '097 678 9012', 'quanghuy@example.com', 5, 'ONLINE'],
  [2, 2, '09:00', '11:00', 'CANCELLED', 'Bùi Thanh Mai', '098 789 0123', 'thanhmai@example.com', 2, 'ONLINE'],
  [3, 6, '16:00', '18:00', 'HELD', 'Ngô Tuấn Anh', '032 890 1234', null, 8, 'STAFF_ASSISTED'],
  [0, 6, '19:00', '21:00', 'HELD', 'Đặng Ngọc Linh', '033 901 2345', 'ngoclinh@example.com', 6, 'ONLINE'],
  [4, 2, '09:00', '11:00', 'HELD', 'Lý Gia Hân', '034 012 3456', 'giahan@example.com', 3, 'ONLINE'],
  [5, 5, '16:00', '18:00', 'HELD', 'Trịnh Đức Anh', '035 123 4567', null, 4, 'STAFF_ASSISTED'],
  [6, 1, '08:00', '10:00', 'HELD', 'Nguyễn Minh Anh', '090 123 4567', 'minhanh@example.com', 4, 'ONLINE'],
  [-1, 4, '10:00', '12:00', 'CANCELLED', 'Phạm Thu Hà', '094 456 7890', 'thuha@example.com', 2, 'ONLINE'],
  [3, 7, '13:00', '15:00', 'HELD', 'Đỗ Quang Huy', '097 678 9012', 'quanghuy@example.com', 6, 'ONLINE'],
];

/** Seed data generated around `now`, so today's grid always has bookings and live rentals. */
export function createFixtureSeed(now: Date, policy: RoomBookingPolicy = roomBookingFixturePolicy) {
  const today = vietnamDate(now);
  const bookings: FixtureBooking[] = sampleRows.map(([dayOffset, roomId, start, end, status, contactName, phone, email, guestCount, channel], index) => {
    const date = addDays(today, dayOffset);
    return {
      id: index + 1, roomId, contactName, phone, email, channel, guestCount, status,
      start: toInstant(date, parseTime(start)), end: toInstant(date, parseTime(end)),
    };
  });
  const rentals: FixtureRental[] = [];
  const orders: FixtureOrder[] = [];
  // Live items around the current time (the demo in docs/study-room-check-in-out.md): a booking
  // that has just started (check-in or no-show), a checked-in booking (extend, transfer, checkout),
  // a checked-out room with an unpaid order (ready blocked) and one with a paid order (ready allowed).
  const open = parseTime(policy.opensAt);
  const close = parseTime(policy.closesAt);
  const slot = policy.slotMinutes;
  const current = Math.floor(vietnamMinutes(now) / slot) * slot;
  const at = (minutes: number) => toInstant(today, minutes);
  if (current - slot >= open && current + 3 * slot <= close) {
    const checkedIn: FixtureBooking = {
      id: bookings.length + 1, roomId: 2, contactName: 'Nguyễn Lan', phone: '092 222 3333', email: 'nguyenlan@example.com',
      channel: 'ONLINE', guestCount: 3, start: at(current - slot), end: at(current + 3 * slot), status: 'CHECKED_IN',
    };
    const justStarted: FixtureBooking = {
      id: bookings.length + 2, roomId: 7, contactName: 'Vũ Hoàng Long', phone: '039 444 5555', email: null,
      channel: 'STAFF_ASSISTED', guestCount: 5, start: at(current), end: at(current + 3 * slot), status: 'HELD',
    };
    bookings.push(checkedIn, justStarted);
    const snapshotOf = (roomId: number) => {
      const room = fixtureRooms(policy).find((item) => item.id === roomId)!;
      return { hourlyRate: room.hourlyRate, minimumDurationMinutes: room.minimumDurationMinutes, roundingBlockMinutes: policy.roundingBlockMinutes };
    };
    const rental = (fields: Pick<FixtureRental, 'id' | 'roomId' | 'bookingId' | 'contactName' | 'phone' | 'guestCount' | 'checkedInAt' | 'expectedCheckoutAt'>): FixtureRental => ({
      ...fields, checkedOutAt: null, snapshot: snapshotOf(fields.roomId), endReason: null, billing: null,
      movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null,
    });
    /** A walk-in rental checked out at the start of the current cell, with its order (paid or not; BL-060). */
    const checkedOutWalkIn = (fields: Parameters<typeof rental>[0], paid: boolean): FixtureRental => {
      const base = rental(fields);
      const checkedOutAt = at(current);
      const billing = billRental({ checkedInAt: base.checkedInAt, checkedOutAt, snapshot: base.snapshot, endReason: 'CHECKED_OUT' });
      const orderId = orders.length + 1;
      orders.push({
        id: orderId, rentalIds: [base.id], status: paid ? 'PAID' : 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: paid ? billing.amount : 0,
      });
      return { ...base, checkedOutAt, endReason: 'CHECKED_OUT', orderId, billing };
    };
    rentals.push(
      rental({
        id: 1, roomId: 2, bookingId: checkedIn.id, contactName: checkedIn.contactName, phone: checkedIn.phone, guestCount: checkedIn.guestCount,
        checkedInAt: checkedIn.start, expectedCheckoutAt: checkedIn.end,
      }),
      checkedOutWalkIn({
        id: 2, roomId: 4, bookingId: null, contactName: 'Trần Quốc Bảo', phone: '091 555 6666', guestCount: 2,
        checkedInAt: at(current - slot), expectedCheckoutAt: at(current + slot),
      }, false),
      checkedOutWalkIn({
        id: 3, roomId: 5, bookingId: null, contactName: 'Lê Minh Châu', phone: '098 777 8888', guestCount: 3,
        checkedInAt: at(current - slot), expectedCheckoutAt: at(current + slot),
      }, true),
    );
    // P08 stays free: the walk-in and transfer target of the demo.
  }
  return { bookings, rentals, orders };
}
