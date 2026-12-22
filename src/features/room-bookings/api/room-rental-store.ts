import type { FixtureOrder, FixtureRental } from '../fixtures/room-bookings.fixture.ts';
import { billRental, carryOverSnapshot, estimateRentalAmount } from '../fixtures/room-rental-billing.ts';
import { intervalsOverlap, parseTime, toInstant, vietnamDate, vietnamMinutes, type Interval } from '../room-schedule.ts';

const intervalsOverlapOrNull = (a: Interval | null, b: Interval) => a !== null && intervalsOverlap(a, b);
import { bookingContactSchema } from '../schemas/room-booking.schema.ts';
import type {
  CheckoutPreview, MoveOptions, MoveResult, MoveTargetReason, ReadyBlocker, RentalAction, RentalEndReason, RentalOrder,
  RentalSnapshot, RoomRental,
} from '../schemas/room-rental.schema.ts';
import { RoomBookingError } from './room-booking-store.ts';
import {
  bookingCode, minuteMs, orderCode, rentalStatus, type FixtureState,
} from './room-fixture-state.ts';

export type WalkInInput = { roomId: number; expectedCheckoutAt: string; contactName: string; phone: string; guestCount: number };
/** D23: the optional reason of an extension or transfer, 1–255 characters after trimming; sent only when filled. */
export type RentalChangeReason = { reason?: string };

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
    return { id: order.id, code: orderCode(order.id), status: order.status, paymentState: state.payment.stateOf(order), roomCharge, itemsAmount: order.itemsAmount, paidAmount: order.paidAmount, total };
  }

  const orderTotal = (order: FixtureOrder) => rentals.filter((item) => order.rentalIds.includes(item.id))
    .reduce((sum, item) => sum + (item.billing?.amount ?? 0), order.itemsAmount);

  /**
   * Every live order of the guest's stay: the linked order, orders that carry a room charge of the
   * rental or of a rental it moved from, and orders the POS created for them (BL-058 R20).
   */
  function ordersOfStay(rental: FixtureRental) {
    const chain = new Set<number>();
    for (let item: FixtureRental | undefined = rental; item; item = rentals.find((other) => other.id === item!.movedFromRentalId)) chain.add(item.id);
    return orders.filter((order) => order.status !== 'CANCELLED' && (order.id === rental.orderId
      || order.rentalIds.some((id) => chain.has(id)) || (order.serviceRentalId != null && chain.has(order.serviceRentalId))));
  }

  /** BL-060: the order a checkout left unpaid can be paid from BH10 (D24). */
  function canPay(rental: FixtureRental) {
    const order = orders.find((item) => item.id === rental.orderId);
    return rental.endReason === 'CHECKED_OUT' && order?.status === 'OPEN' && order.paidAmount < orderTotal(order);
  }

  /** An order whose amount must not change: paid, cancelled, or with a payment in flight (BL-060 P17). */
  const reusable = (order: FixtureOrder | undefined): order is FixtureOrder => order?.status === 'OPEN' && state.payment.lockOf(order.id) === null;

  /** R16 (BL-058 R20): readiness needs settled orders without pending items. */
  function readyBlockers(rental: FixtureRental): ReadyBlocker[] {
    // R16a: a moved-from rental is ready once staff checked the room; the order follows the guest.
    if (rentalStatus(rental) !== 'CHECKED_OUT' || rental.endReason === 'MOVED') return [];
    const stay = ordersOfStay(rental);
    return [
      ...(stay.length === 0 || stay.some((order) => order.paidAmount < orderTotal(order)) ? ['ORDER_UNPAID' as const] : []),
      ...(stay.some((order) => order.pendingItems > 0) ? ['ITEMS_PENDING' as const] : []),
    ];
  }

  function allowedActions(rental: FixtureRental): RentalAction[] {
    switch (rentalStatus(rental)) {
      case 'IN_USE': return [
        ...(extensionTargets(rental).length > 0 ? ['EXTEND' as const] : []),
        ...(moveEndAllowed(rental, moveEnd(rental, time())) && moveTargets(rental).some((room) => room.available) ? ['MOVE' as const] : []),
        'CHECK_OUT',
      ];
      // A moved-from rental is never checked out again: checkout belongs to the rental it moved to.
      case 'CHECKED_OUT': return [
        ...(rental.endReason === 'MOVED' ? [] : ['CHECK_OUT' as const]),
        ...(canPay(rental) ? ['PAY' as const] : []),
        ...(readyBlockers(rental).length === 0 ? ['CONFIRM_READY' as const] : []),
      ];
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
      // An overstaying guest owes at least the time until now, which is always after check-in.
      estimatedAmount: status === 'IN_USE'
        ? estimateRentalAmount(rental.snapshot, rental.checkedInAt, new Date(Math.max(Date.parse(rental.expectedCheckoutAt), time())).toISOString())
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
    if (!Number.isInteger(guestCount) || guestCount < 1) throw new RoomBookingError(400, 'INVALID_INPUT');
    if (guestCount > roomById(roomId)!.capacity) throw new RoomBookingError(409, 'ROOM_CAPACITY_EXCEEDED');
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

  function findInUse(id: number) {
    const rental = findRental(id);
    if (rentalStatus(rental) !== 'IN_USE') throw new RoomBookingError(409, 'RENTAL_NOT_IN_USE');
    return rental;
  }

  const checkInDayMinutes = (rental: FixtureRental, instant: number) => (instant - Date.parse(toInstant(vietnamDate(new Date(rental.checkedInAt)), 0))) / minuteMs;

  /** R9 grid and hour limits; the overlap check (SLOT_CONFLICT) is separate. */
  function isExtensionTarget(rental: FixtureRental, target: number) {
    const minutes = checkInDayMinutes(rental, target);
    return !Number.isNaN(target) && target > time() && minutes <= parseTime(policy.closesAt)
      && (minutes - parseTime(policy.opensAt)) % policy.slotMinutes === 0;
  }

  /** R4 overlap with held bookings and other rentals of the room over `[now, end)`. */
  function overlapsRoom(rental: FixtureRental, end: string) {
    const interval = { start: nowIso(), end };
    return state.overlapsHeld(rental.roomId, end)
      || rentals.some((other) => other !== rental && other.roomId === rental.roomId && intervalsOverlapOrNull(state.rentalInterval(other), interval));
  }

  /** The nearest 30-minute grid point strictly after `now`; the expected checkout is on the grid. */
  function nextMarkAfter(rental: FixtureRental, now: number) {
    const slotMs = policy.slotMinutes * minuteMs;
    const base = Date.parse(rental.expectedCheckoutAt);
    return base + Math.floor((now - base) / slotMs + 1) * slotMs;
  }

  /** Valid targets other than the current value; only the nearest two can be valid if later ones are. */
  function extensionTargets(rental: FixtureRental) {
    const slotMs = policy.slotMinutes * minuteMs;
    const base = Date.parse(rental.expectedCheckoutAt);
    const first = nextMarkAfter(rental, time());
    return [first, first + slotMs]
      .filter((target) => target !== base && isExtensionTarget(rental, target) && !overlapsRoom(rental, new Date(target).toISOString()));
  }

  /** R11: the new rental keeps the planned end, or ends at the next 30-minute mark when the guest overstays. */
  function moveEnd(rental: FixtureRental, now: number) {
    return Math.max(Date.parse(rental.expectedCheckoutAt), nextMarkAfter(rental, now));
  }

  const moveEndAllowed = (rental: FixtureRental, end: number) => checkInDayMinutes(rental, end) <= parseTime(policy.closesAt);

  /** R11: every other room with the reason it cannot take the guests now. */
  function moveTargets(rental: FixtureRental): MoveOptions['rooms'] {
    const end = new Date(moveEnd(rental, time())).toISOString();
    return state.rooms.filter((room) => room.id !== rental.roomId).map((room) => {
      const reason = moveBlocker(rental, room.id, end);
      return { id: room.id, code: room.code, name: room.name, capacity: room.capacity, available: reason === null, reason };
    });
  }

  /** R4 for the target room over `[now, end)`, `end` being the new rental's expected checkout. */
  function moveBlocker(rental: FixtureRental, roomId: number, end: string): MoveTargetReason | null {
    const blocker = state.roomBlocker(roomId);
    if (blocker) return blocker;
    if (roomById(roomId)!.capacity < rental.guestCount) return 'CAPACITY_EXCEEDED';
    return state.overlapsHeld(roomId, end) ? 'SLOT_CONFLICT' : null;
  }

  /** R13/R14 at instant `at` (ms); callers read the clock once and record the same instant. */
  function bill(rental: FixtureRental, endReason: RentalEndReason, at: number) {
    // Written as !(a > b), not a <= b, so that an invalid time (NaN) is rejected too.
    if (!(at > Date.parse(rental.checkedInAt))) throw new RoomBookingError(409, 'CHECKOUT_FAILED');
    return billRental({ checkedInAt: rental.checkedInAt, checkedOutAt: new Date(at).toISOString(), snapshot: rental.snapshot, endReason });
  }

  /**
   * R8: the first transfer or checkout creates the order; later rentals join it. The charge goes
   * to an open order only: a paid or cancelled linked order, or one with a payment in flight
   * (BL-060 P17), keeps its existing charges. The ending rental is billed on a new order (BL-058 D14).
   */
  function attachToOrder(rental: FixtureRental): FixtureOrder {
    const previous = orders.find((item) => item.id === rental.orderId);
    let order = previous;
    if (!reusable(order)) {
      if (previous?.rentalIds.includes(rental.id) && rental.billing === null) {
        // A transfer links its new rental before it has a charge. Keep the POS context when splitting it off.
        if (previous.rentalIds[0] === rental.id) previous.serviceRentalId ??= rental.id;
        previous.rentalIds = previous.rentalIds.filter((id) => id !== rental.id);
      }
      order = {
        id: state.takeOrderId(), rentalIds: [], status: 'OPEN', itemsAmount: 0, pendingItems: 0, paidAmount: 0, shiftId: state.shift.currentId(),
      };
      orders.push(order);
      rental.orderId = order.id;
    }
    if (!order.rentalIds.includes(rental.id)) order.rentalIds.push(rental.id);
    return order;
  }

  /**
   * BL-063 S13: a new order belongs to the shift that creates it. A charge that joins the rental's
   * open order needs no shift, so a guest can always leave with an existing order.
   */
  /** D22: check-in and walk-in need an open shift, as on the backend (UC-034 precondition). */
  function assertShiftOpen() {
    if (!state.shift.isOpen()) throw new RoomBookingError(409, 'SHIFT_NOT_OPEN');
  }

  function assertShiftForNewOrder(rental: FixtureRental) {
    if (!reusable(orders.find((item) => item.id === rental.orderId)) && !state.shift.isOpen()) throw new RoomBookingError(409, 'SHIFT_NOT_OPEN');
  }

  type StartFields = Pick<FixtureRental, 'roomId' | 'bookingId' | 'contactName' | 'phone' | 'guestCount' | 'expectedCheckoutAt'>
    & Partial<Pick<FixtureRental, 'snapshot' | 'movedFromRentalId' | 'orderId' | 'checkedInAt'>>;

  function startRental(fields: StartFields) {
    const rental: FixtureRental = {
      snapshot: snapshotOf(fields.roomId), movedFromRentalId: null, orderId: null, checkedInAt: nowIso(), ...fields,
      id: state.takeRentalId(), checkedOutAt: null, endReason: null, billing: null, movedToRentalId: null, readyConfirmedAt: null,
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
      assertShiftOpen();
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
      assertShiftOpen();
      expireHolds();
      const parsed = bookingContactSchema({ channel: 'STAFF_ASSISTED', maxGuests: 255 }).safeParse({ ...input, email: '' });
      if (!parsed.success) throw new RoomBookingError(400, 'INVALID_INPUT');
      const room = roomById(input.roomId);
      if (room?.status !== 'ACTIVE') throw new RoomBookingError(409, 'ROOM_UNAVAILABLE');
      assertGuestCount(room.id, parsed.data.guestCount);
      assertWalkInEnd(input.expectedCheckoutAt);
      const expectedCheckoutAt = new Date(input.expectedCheckoutAt).toISOString();
      assertRoomFree(room.id, expectedCheckoutAt, null);
      return toDto(startRental({
        roomId: room.id, bookingId: null, contactName: parsed.data.contactName, phone: parsed.data.phone,
        guestCount: parsed.data.guestCount, expectedCheckoutAt,
      }));
    },

    /** R9/R10: a new absolute expected checkout; no money changes before checkout. The reason (D23) is not stored. */
    extendRental(id: number, { expectedCheckoutAt }: RentalChangeReason & { expectedCheckoutAt: string }): RoomRental {
      const rental = findInUse(id);
      const target = Date.parse(expectedCheckoutAt);
      if (!isExtensionTarget(rental, target)) throw new RoomBookingError(400, 'INVALID_EXTENSION');
      const end = new Date(target).toISOString();
      if (overlapsRoom(rental, end)) throw new RoomBookingError(409, 'SLOT_CONFLICT');
      rental.expectedCheckoutAt = end;
      return toDto(rental);
    },

    moveOptions(id: number): MoveOptions {
      const rental = findInUse(id);
      const now = time();
      const currentCharge = now > Date.parse(rental.checkedInAt) ? bill(rental, 'MOVED', now).amount : 0;
      return { rooms: moveTargets(rental), currentCharge };
    },

    /**
     * R11/R12: end the old rental (no minimum) and continue in the new room on the same order.
     * Every check runs before the first write, so a rejected transfer changes nothing.
     */
    moveRental(id: number, { roomId }: RentalChangeReason & { roomId: number }): MoveResult {
      const rental = findInUse(id);
      if (roomId === rental.roomId) throw new RoomBookingError(400, 'INVALID_INPUT');
      const now = time();
      const end = moveEnd(rental, now);
      if (!moveEndAllowed(rental, end)) throw new RoomBookingError(400, 'INVALID_TIME_RANGE');
      const expectedCheckoutAt = new Date(end).toISOString();
      const reason = roomById(roomId) ? moveBlocker(rental, roomId, expectedCheckoutAt) : 'ROOM_UNAVAILABLE';
      if (reason) throw new RoomBookingError(409, 'MOVE_TARGET_UNAVAILABLE', { reason });
      const at = new Date(now).toISOString();
      const billing = bill(rental, 'MOVED', now);
      assertShiftForNewOrder(rental);
      // Writes start here.
      const order = attachToOrder(rental);
      const next = startRental({
        checkedInAt: at,
        roomId, bookingId: rental.bookingId, contactName: rental.contactName, phone: rental.phone, guestCount: rental.guestCount,
        expectedCheckoutAt, snapshot: carryOverSnapshot(rental.snapshot, billing),
        movedFromRentalId: rental.id, orderId: order.id,
      });
      order.rentalIds.push(next.id);
      Object.assign(rental, { checkedOutAt: at, endReason: 'MOVED', billing, movedToRentalId: next.id });
      return { from: toDto(rental), to: toDto(next) };
    },

    /** Informative only (D11): what checkout would record now, with the order's other charges. */
    checkoutPreview(id: number): CheckoutPreview {
      const rental = findInUse(id);
      const now = time();
      const billing = bill(rental, 'CHECKED_OUT', now);
      // Only an open, unlocked linked order is reused by checkout (attachToOrder, D14); otherwise
      // checkout starts a new order that carries this room charge alone.
      const order = orderOf(rental);
      const reused = order && reusable(orders.find((item) => item.id === order.id)) ? order : null;
      const roomCharge = (reused?.roomCharge ?? 0) + billing.amount;
      const itemsAmount = reused?.itemsAmount ?? 0;
      return { at: new Date(now).toISOString(), actualMinutes: billing.actualMinutes, billableMinutes: billing.billableMinutes, roomCharge, itemsAmount, total: roomCharge + itemsAmount };
    },

    /** R15: idempotent; the stored time and charge are returned on retry, also for a moved-from rental. */
    checkOut(id: number): RoomRental {
      const rental = findRental(id);
      if (rentalStatus(rental) !== 'IN_USE') return toDto(rental);
      const now = time();
      const billing = bill(rental, 'CHECKED_OUT', now);
      assertShiftForNewOrder(rental);
      attachToOrder(rental);
      Object.assign(rental, { checkedOutAt: new Date(now).toISOString(), endReason: 'CHECKED_OUT', billing });
      return toDto(rental);
    },

    /** R16/R16a: staff confirm the room is ready; a retry on a completed rental changes nothing. */
    confirmReady(id: number): RoomRental {
      const rental = findRental(id);
      const status = rentalStatus(rental);
      if (status === 'COMPLETED') return toDto(rental);
      const blockers = readyBlockers(rental);
      if (status !== 'CHECKED_OUT' || blockers.length > 0) throw new RoomBookingError(409, 'ROOM_NOT_READY_TO_CONFIRM', { readyBlockers: blockers });
      rental.readyConfirmedAt = nowIso();
      return toDto(rental);
    },
  };
}

export type RoomRentalStore = ReturnType<typeof createRoomRentalStore>;
