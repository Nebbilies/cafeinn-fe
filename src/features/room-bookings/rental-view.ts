import { formatTime, vietnamMinutes } from './room-schedule.ts';
import type { RoomBooking } from './schemas/room-booking.schema.ts';
import type {
  CheckInBlocker, CheckoutPreview, MoveTargetReason, ReadyBlocker, RoomRental,
} from './schemas/room-rental.schema.ts';

// Pure view model for the BH10 dialogs. It only maps server fields (allowedActions, blockers,
// statuses, amounts) to buttons and translation keys; it never decides eligibility or money.

export type RentalButtonId = 'orderItems' | 'extend' | 'move' | 'checkOut' | 'pay' | 'confirmReady';
export type BookingButtonId = 'checkIn' | 'cancel' | 'markNoShow';
export type DialogButton<Id extends string> = { id: Id; disabled: boolean; reasonKey: string | null };

/** Hint for buttons of later backlog items (D8): payment (BL-060). Ordering for a room arrived with BL-058. */
const minuteMs = 60_000;
const enabled = <Id extends string>(id: Id): DialogButton<Id> => ({ id, disabled: false, reasonKey: null });
const blocked = <Id extends string>(id: Id, reasonKey: string): DialogButton<Id> => ({ id, disabled: true, reasonKey });

export const readyBlockerKey = (code: ReadyBlocker) => `roomBookings.readyBlockers.${code}`;
export const checkInBlockerKey = (code: CheckInBlocker) => `roomBookings.checkInBlockers.${code}`;
export const moveReasonKey = (code: MoveTargetReason) => `roomBookings.rental.moveReasons.${code}`;

const isPaid = (rental: RoomRental) => rental.order !== null && rental.order.paidAmount >= rental.order.total;

/**
 * Visible BH10 buttons for a rental, in their Figma positions. An action the server allows is
 * enabled; "ready" with server blockers is disabled with the first reason; anything else is hidden.
 */
export function rentalDialogButtons(rental: RoomRental): DialogButton<RentalButtonId>[] {
  const can = (action: RoomRental['allowedActions'][number]) => rental.allowedActions.includes(action);
  switch (rental.status) {
    case 'IN_USE':
      return [
        enabled('orderItems'),
        ...(can('EXTEND') ? [enabled('extend' as const)] : []),
        ...(can('MOVE') ? [enabled('move' as const)] : []),
        ...(can('CHECK_OUT') ? [enabled('checkOut' as const)] : []),
      ];
    case 'CHECKED_OUT': {
      const ready = readyButton(rental, can('CONFIRM_READY'));
      // Checkout stays allowed for safe retries but never gets a button (spec "allowedActions").
      // "Thanh toán" follows the server's PAY (BL-060 D24): a locked or paid order has none.
      return [...(can('PAY') ? [enabled('pay' as const)] : []), ...ready];
    }
    case 'COMPLETED':
      return [];
  }
}

/** "Xác nhận phòng sẵn sàng": enabled, disabled with the first blocker, or hidden. */
function readyButton(rental: RoomRental, allowed: boolean): DialogButton<RentalButtonId>[] {
  if (allowed) return [enabled('confirmReady')];
  const [blocker] = rental.readyBlockers;
  return blocker ? [blocked('confirmReady', readyBlockerKey(blocker))] : [];
}

/** "Nhận phòng": enabled, disabled with the server's blocker, or hidden. */
function checkInButton(booking: RoomBooking, allowed: boolean): DialogButton<BookingButtonId>[] {
  if (allowed) return [enabled('checkIn')];
  return booking.checkInBlocker ? [blocked('checkIn', checkInBlockerKey(booking.checkInBlocker))] : [];
}

/** Visible BH10 buttons for a held booking: check-in (or why not), cancel, no-show. */
export function bookingDialogButtons(booking: RoomBooking): DialogButton<BookingButtonId>[] {
  const can = (action: RoomBooking['allowedActions'][number]) => booking.allowedActions.includes(action);
  const checkIn = checkInButton(booking, can('CHECK_IN'));
  return [
    ...checkIn,
    ...(can('CANCEL') ? [enabled('cancel' as const)] : []),
    ...(can('MARK_NO_SHOW') ? [enabled('markNoShow' as const)] : []),
  ];
}

/**
 * The BH10 buttons for the rooms and orders switches (docs/study-room-check-in-out.md, "Buttons per switch
 * combination"). "Gọi món cho phòng" needs the rental and the POS on the same source, so an id never crosses
 * between the fixture and the backend; "Thanh toán" needs fixture rooms (N5: no live payment yet). Pass the
 * switches in; this file never reads them.
 */
export function visibleRentalDialogButtons(rental: RoomRental, liveRooms: boolean, liveOrders: boolean): DialogButton<RentalButtonId>[] {
  return rentalDialogButtons(rental).filter((button) => (button.id === 'orderItems' ? liveRooms === liveOrders : button.id !== 'pay' || !liveRooms));
}

/** D29: while the backend serves rooms, checkout does not lead to a payment, and its labels say so. */
export function checkoutLabelKeys(liveRooms: boolean) {
  return liveRooms
    ? { button: 'roomBookings.rental.buttons.checkOutLive', confirm: 'roomBookings.rental.checkout.confirmLive' }
    : { button: 'roomBookings.rental.buttons.checkOut', confirm: 'roomBookings.rental.checkout.confirm' };
}

/**
 * D25: a selection on the current cell can start a walk-in in both modes. Only the fixture keeps it for walk-ins
 * (no assisted booking, the note shown); the backend also books a slot that starts now (B6).
 */
export function walkInSelectionButtons(liveRooms: boolean, currentCell: boolean) {
  return { walkIn: currentCell, onlyWalkIn: currentCell && !liveRooms };
}

const primaryButtons: ReadonlySet<string> = new Set(['checkIn', 'checkOut', 'confirmReady']);

/**
 * Rows of BH10 action buttons at 560px; the close button always ends the last row. Up to two
 * actions fit beside it; with three or more, the secondary actions get their own row above and the
 * primary action (check-in, checkout, ready) stays with the close button.
 */
export function splitDialogButtons<Button extends { id: string }>(buttons: Button[]): Button[][] {
  const secondary = buttons.filter((button) => !primaryButtons.has(button.id));
  const primary = buttons.filter((button) => primaryButtons.has(button.id));
  return buttons.length >= 3 ? [secondary, primary] : [[...secondary, ...primary]];
}

/** D7 status texts for a rental. */
export function rentalStatusKey(rental: RoomRental): string {
  if (rental.status !== 'CHECKED_OUT') return `roomBookings.rental.status.${rental.status}`;
  if (rental.endReason === 'MOVED') return 'roomBookings.rental.status.MOVED';
  return isPaid(rental) ? 'roomBookings.rental.status.CHECKED_OUT_PAID' : 'roomBookings.rental.status.CHECKED_OUT_UNPAID';
}

/** Booking status text; "Đã trả phòng" is shown from the rental, it is not a booking status (G3). */
export function bookingStatusKey(booking: RoomBooking): string {
  const ended = booking.rental?.status === 'CHECKED_OUT' || booking.rental?.status === 'COMPLETED';
  return ended ? 'roomBookings.status.CHECKED_OUT' : `roomBookings.status.${booking.status}`;
}

/** "14:05" in Vietnam time for an instant. */
export function formatInstantTime(iso: string): string {
  return formatTime(vietnamMinutes(new Date(iso)));
}

/** Moves a proposed expected checkout by 30-minute steps; the server validates the target (R9). */
export function stepExpectedCheckout(iso: string, steps: number): string {
  return new Date(Date.parse(iso) + steps * 30 * minuteMs).toISOString();
}

/** The extension dialog opens at the current expected end + 60 minutes (R9). */
export function initialExtensionTarget(rental: RoomRental): string {
  return stepExpectedCheckout(rental.expectedCheckoutAt, 2);
}

/**
 * Minutes behind the walk-in "Giá dự kiến": the selected cells, at least the room minimum, which
 * billing applies (R6). The minutes left until the end would give an odd, too-low amount.
 */
export function walkInEstimateMinutes(selectedMinutes: number, minimumDurationMinutes: number): number {
  return Math.max(selectedMinutes, minimumDurationMinutes);
}

export type RentalActionResult = 'extended' | 'moved' | 'checkedOut' | 'ready';

/** Toast text (key and values) after a rental action, for the schedule and list pages. */
export function rentalActionToast(action: RentalActionResult, rental: RoomRental): { key: string; values: Record<string, string> } {
  const keys: Record<RentalActionResult, string> = {
    extended: 'roomBookings.rental.extend.toast',
    moved: 'roomBookings.rental.move.toast',
    checkedOut: 'roomBookings.rental.checkout.toast',
    ready: 'roomBookings.rental.readyToast',
  };
  const key = action === 'checkedOut' && rental.readyBlockers.includes('ORDER_UNPAID')
    ? 'roomBookings.rental.checkout.unpaidToast'
    : keys[action];
  return { key, values: { room: rental.room.code, time: formatInstantTime(rental.expectedCheckoutAt) } };
}

/**
 * Room charge row of the checkout preview. The preview's roomCharge includes the earlier rentals
 * already billed on the same order (transfers); this rental's part is the difference to the open
 * order's roomCharge, both server values. Same line as BH10 after checkout ("Lượt này …").
 */
export function checkoutPreviewChargeView(rental: RoomRental, preview: CheckoutPreview) {
  // Checkout reuses the linked order only while it is open and has no payment in flight (BL-058 D14,
  // BL-060 P17); otherwise the preview holds this rental alone.
  const earlier = rental.order?.paymentState === 'UNPAID' ? rental.order.roomCharge : 0;
  return { roomCharge: preview.roomCharge, rentalCharge: preview.roomCharge - earlier, partOfOrder: earlier > 0 };
}

/** D11: what the checkout dialog shows after confirmation, read from the returned rental only. */
export function checkoutResultView(rental: RoomRental) {
  if (rental.checkedOutAt === null || rental.billing === null) return null;
  return {
    checkedOutAt: rental.checkedOutAt,
    actualMinutes: rental.billing.actualMinutes,
    billableMinutes: rental.billing.billableMinutes,
    amount: rental.billing.amount,
    orderCode: rental.order?.code ?? null,
    // The order's room charge; after a transfer it also holds the earlier rentals (R12).
    orderRoomCharge: rental.order?.roomCharge ?? null,
    orderTotal: rental.order?.total ?? null,
    partOfOrder: rental.order !== null && rental.order.roomCharge !== rental.billing.amount,
  };
}

/**
 * Ties a write's result to the dialog, rental or selection that sent it. `open` starts a session and
 * `close` ends it; a handler wrapped by `guard` when the request is sent runs only if that same session
 * is still open when the answer arrives. The cache is refreshed by the mutation itself either way; a late
 * answer only skips the screen change (switching BH10, closing a dialog, clearing a selection).
 */
export function createResultGate() {
  let session: object | null = null;
  return {
    open() { session = {}; },
    close() { session = null; },
    guard<T>(handler: (value: T) => void) {
      const sent = session;
      return (value: T) => { if (sent !== null && sent === session) handler(value); };
    },
  };
}
