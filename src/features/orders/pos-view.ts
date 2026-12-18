import { parsePositiveId as positiveId } from '../../shared/utils/url-id.ts';
import type { MenuItem, NewOrderLine, Order, OrderContext, OrderItem } from './schemas/order.schema.ts';

// Pure view model for the POS (BH03). It keeps the unsent draft, reads the context from the URL
// and maps server fields to buttons and translation keys; it never decides prices or eligibility.

/** Context in the URL (D7). A takeaway order only gets one after its first confirmation. */
export type PosContext =
  | { serviceType: 'DINE_IN'; tableId: number }
  | { serviceType: 'STUDY_ROOM'; rentalId: number }
  | { serviceType: 'TAKEAWAY'; orderId: number | null };

/** `?table`, `?rental` or `?order`; anything else (none, several, invalid) is no context. */
export function parsePosContext(params: { get(name: string): string | null }): PosContext | null {
  const raw = { table: params.get('table'), rental: params.get('rental'), order: params.get('order') };
  if (Object.values(raw).filter((value) => value !== null).length !== 1) return null;
  const tableId = positiveId(raw.table);
  if (tableId !== null) return { serviceType: 'DINE_IN', tableId };
  const rentalId = positiveId(raw.rental);
  if (rentalId !== null) return { serviceType: 'STUDY_ROOM', rentalId };
  const orderId = positiveId(raw.order);
  return orderId === null ? null : { serviceType: 'TAKEAWAY', orderId };
}

/** The query string for a context; a takeaway without an order has none. */
export function posContextSearch(context: PosContext): string {
  switch (context.serviceType) {
    case 'DINE_IN': return `?table=${context.tableId}`;
    case 'STUDY_ROOM': return `?rental=${context.rentalId}`;
    case 'TAKEAWAY': return context.orderId === null ? '' : `?order=${context.orderId}`;
  }
}

export function orderContextOf(context: PosContext): OrderContext {
  switch (context.serviceType) {
    case 'DINE_IN': return { serviceType: 'DINE_IN', tableId: context.tableId };
    case 'STUDY_ROOM': return { serviceType: 'STUDY_ROOM', rentalId: context.rentalId };
    case 'TAKEAWAY': return { serviceType: 'TAKEAWAY' };
  }
}

export const sameContext = (a: PosContext | null, b: PosContext | null) => JSON.stringify(a) === JSON.stringify(b);

// Draft lines (D3): edited freely, sent together on confirmation.

export const iceOptions = ['LESS_ICE', 'NO_ICE', 'NORMAL'] as const;
export type IceOption = (typeof iceOptions)[number];

export type DraftLine = {
  key: number; menuItemId: number; name: string; unitPrice: number; quantity: number; ice: IceOption; note: string;
};
/**
 * The draft and the context it was started in. The binding is set by the first line added with a
 * context and cleared when the draft is empty, so lines never move to another table, room or
 * takeaway order without the user saying so (`draftContextConflict`).
 */
export type Draft = { lines: DraftLine[]; nextKey: number; context: PosContext | null };
export type DraftAction =
  | { type: 'add'; item: Pick<MenuItem, 'id' | 'name' | 'unitPrice'>; context: PosContext | null }
  | { type: 'increment' | 'decrement' | 'remove'; key: number }
  | { type: 'setOptions'; key: number; ice: IceOption; note: string }
  /** The user moves the draft to `context`, or the draft's own order got a new URL. */
  | { type: 'bind'; context: PosContext | null }
  /** A confirmation succeeded: only the lines it sent leave the draft; the rest stays bound to `context`. */
  | { type: 'sent'; keys: readonly number[]; context: PosContext | null }
  | { type: 'clear' };

export const emptyDraft: Draft = { lines: [], nextKey: 1, context: null };
export const maxDraftQuantity = 99;
/** Room left for the ice text and its separator in the 255-character `ghi_chu` (D4). */
export const maxDraftNoteLength = 230;

const plain = (line: DraftLine) => line.ice === 'NORMAL' && line.note.trim() === '';

/** An empty draft is bound to nothing. */
const withLines = (draft: Draft, lines: DraftLine[], context = draft.context): Draft => ({ ...draft, lines, context: lines.length === 0 ? null : context });

export function draftReducer(draft: Draft, action: DraftAction): Draft {
  const update = (key: number, change: (line: DraftLine) => DraftLine | null) => withLines(draft, draft.lines.flatMap((line) => {
    if (line.key !== key) return [line];
    const next = change(line);
    return next ? [next] : [];
  }));
  switch (action.type) {
    case 'add': {
      // A draft started without a context takes the first one it is used in.
      const bound = draft.context ?? action.context;
      // D5: a tap on an item already in the draft without options adds a unit to that line.
      const same = draft.lines.find((line) => line.menuItemId === action.item.id && plain(line));
      if (same) return { ...update(same.key, (line) => ({ ...line, quantity: Math.min(maxDraftQuantity, line.quantity + 1) })), context: bound };
      const line: DraftLine = { key: draft.nextKey, menuItemId: action.item.id, name: action.item.name, unitPrice: action.item.unitPrice, quantity: 1, ice: 'NORMAL', note: '' };
      return { lines: [...draft.lines, line], nextKey: draft.nextKey + 1, context: bound };
    }
    case 'increment': return update(action.key, (line) => ({ ...line, quantity: Math.min(maxDraftQuantity, line.quantity + 1) }));
    case 'decrement': return update(action.key, (line) => ({ ...line, quantity: Math.max(1, line.quantity - 1) }));
    case 'remove': return update(action.key, () => null);
    case 'setOptions': return update(action.key, (line) => ({ ...line, ice: action.ice, note: action.note.slice(0, maxDraftNoteLength) }));
    case 'bind': return withLines(draft, draft.lines, action.context);
    case 'sent': return withLines(draft, draft.lines.filter((line) => !action.keys.includes(line.key)), action.context);
    case 'clear': return withLines(draft, []);
  }
}

/**
 * The draft belongs to another context than the one on screen (the URL changed by "Đổi",
 * Back/Forward or a link). Nothing is sent until the user moves the lines, drops them or goes back.
 * With no context on screen there is nothing to confirm, so there is no conflict either.
 */
export function draftContextConflict(draft: Draft, context: PosContext | null): boolean {
  return draft.lines.length > 0 && draft.context !== null && context !== null && !sameContext(draft.context, context);
}

/** What one confirmation sends, taken when the user clicks: the lines, their keys and the unit count. */
export type DraftSnapshot = { keys: number[]; lines: NewOrderLine[]; units: number };

export function draftSnapshot(draft: Draft, iceText: (ice: IceOption) => string | null): DraftSnapshot {
  return { keys: draft.lines.map((line) => line.key), lines: draftToOrderLines(draft, iceText), units: draftUnits(draft) };
}

/**
 * After a takeaway order is created, the page moves to `?order=<id>` only if it still shows the
 * context the order was sent from; otherwise the user has already moved on (Back, a link).
 */
export function followsCreatedOrder(sentFrom: PosContext, current: PosContext | null): boolean {
  return sentFrom.serviceType === 'TAKEAWAY' && sentFrom.orderId === null && sameContext(sentFrom, current);
}

/** D4: the ice choice text and the free note, joined with " · "; "Bình thường" adds nothing. */
export function buildItemNote(iceText: string | null, note: string): string | null {
  const parts = [iceText, note.trim()].filter((part): part is string => !!part);
  return parts.length === 0 ? null : parts.join(' · ');
}

/** The draft as request lines; `iceText` translates an ice option for the note. */
export function draftToOrderLines(draft: Draft, iceText: (ice: IceOption) => string | null): NewOrderLine[] {
  return draft.lines.map((line) => ({ menuItemId: line.menuItemId, quantity: line.quantity, notes: buildItemNote(iceText(line.ice), line.note) }));
}

export const draftUnits = (draft: Draft) => draft.lines.reduce((sum, line) => sum + line.quantity, 0);

/** "Món mới (tạm tính)": the only amount the client computes (D6); the server confirms prices. */
export const draftEstimate = (draft: Draft) => draft.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);

// Sent lines and cancellation (BL-062 X2–X7, replacing BL-058 R8a).

/**
 * − and remove for a sent line with unprepared units on an order the server lets us cancel from;
 * null hides both. Each opens the cancellation dialog with its starting quantity: − one unit, remove
 * the whole unprepared remainder (X7). The dialog blocks repeated clicks, so there is no pending state.
 */
export function sentLineActions(
  order: Pick<Order, 'allowedActions'>,
  item: Pick<OrderItem, 'remainingQuantity'>,
): { decrease: number; remove: number } | null {
  if (!order.allowedActions.includes('CANCEL_ITEMS') || item.remainingQuantity < 1) return null;
  return { decrease: 1, remove: item.remainingQuantity };
}

/** "Hủy đơn" for an open order; when the server does not offer it, every blocker says why (X6). */
export function cancelOrderState(order: Pick<Order, 'status' | 'allowedActions' | 'cancelBlockers'>) {
  const disabled = !order.allowedActions.includes('CANCEL_ORDER');
  return {
    visible: order.status === 'OPEN',
    disabled,
    reasonKeys: disabled ? order.cancelBlockers.map((blocker) => `orders.cancel.blockers.${blocker}`) : [],
  };
}

/** Quick reasons that fill the reason field and stay editable (X2). */
export const cancelQuickReasons = ['changedMind', 'enteredWrong'] as const;
export const maxCancelReasonLength = 255;

/**
 * X2/X4: the dialog's own checks before sending. `quantity` is null for the order dialog; `max` is the
 * line's unprepared remainder from the server. The server checks both again.
 */
export function cancelFormState({ quantity, max = 0, reason }: { quantity: number | null; max?: number; reason: string }) {
  const quantityValid = quantity === null || (Number.isInteger(quantity) && quantity >= 1 && quantity <= max);
  const trimmed = reason.trim();
  const reasonKey = trimmed === '' ? 'orders.cancel.reason.required' : trimmed.length > maxCancelReasonLength ? 'orders.cancel.reason.tooLong' : null;
  return { quantityValid, reasonKey, disabled: !quantityValid || reasonKey !== null };
}

/** The new order total shown in the item dialog, like the draft estimate (D6); the server confirms it. */
export function totalAfterCancel(order: { amounts: Pick<Order['amounts'], 'total'> }, item: Pick<OrderItem, 'unitPrice'>, quantity: number) {
  return Math.max(0, order.amounts.total - quantity * item.unitPrice);
}

/** Status text of a sent line: "Chưa làm", "1/2 đã làm", "Đã làm", "Đã hủy", "Đang chờ hoàn", "Đã hoàn" (F19). */
export function lineStatusView(item: Pick<OrderItem, 'status' | 'preparedQuantity' | 'remainingQuantity'>): { key: string; values: Record<string, number> } {
  if (item.status === 'PENDING' && item.preparedQuantity > 0) {
    // Units to make: held and refunded units are not counted (F19).
    return { key: 'orders.lineStatus.partial', values: { prepared: item.preparedQuantity, total: item.preparedQuantity + item.remainingQuantity } };
  }
  return { key: `orders.lineStatus.${item.status}`, values: {} };
}

// Confirmation (R2, R7).

export type ConfirmState = { disabled: boolean; reasonKey: string | null };

export function confirmState({ shiftOpen, context, contextEnded = false, draftConflict = false, draftCount, order }: {
  /** undefined while the shift is loading: the server decides then. */
  shiftOpen: boolean | undefined;
  context: PosContext | null;
  /** The rental of a room context is no longer in use. */
  contextEnded?: boolean;
  /** The draft was started in another context (`draftContextConflict`). */
  draftConflict?: boolean;
  draftCount: number;
  order: Pick<Order, 'allowedActions' | 'status' | 'paymentState'> | null;
}): ConfirmState {
  if (context === null) return { disabled: true, reasonKey: 'orders.pos.confirm.noContext' };
  if (contextEnded) return { disabled: true, reasonKey: 'orders.pos.room.ended' };
  if (draftConflict) return { disabled: true, reasonKey: 'orders.pos.confirm.draftElsewhere' };
  if (shiftOpen === false) return { disabled: true, reasonKey: 'orders.pos.shift.closed' };
  // D23: while money is in flight the order is locked; the cart says why and offers BH05.
  if (order?.paymentState === 'AWAITING_BANK') return { disabled: true, reasonKey: 'orders.pos.confirm.paymentPending' };
  if (order?.paymentState === 'NEEDS_RECONCILIATION') return { disabled: true, reasonKey: 'orders.pos.confirm.needsReconciliation' };
  if (order && !order.allowedActions.includes('ADD_ITEMS')) return { disabled: true, reasonKey: order.status === 'PAID' ? 'orders.pos.confirm.orderPaid' : 'orders.pos.confirm.orderClosed' };
  if (draftCount === 0) return { disabled: true, reasonKey: 'orders.pos.confirm.emptyDraft' };
  return { disabled: false, reasonKey: null };
}

/**
 * "Thanh toán" for the cart and the order detail dialog (BL-060, PR #15 B4), from the server's `PAY`.
 * Unsent draft lines are not part of `due`, so they block it with a reason; an order locked by a
 * payment in flight opens BH05 to finish it instead (D23).
 */
export function payAction({ order, draftLines, confirming }: { order: Pick<Order, 'paymentState' | 'allowedActions'>; draftLines: number; confirming: boolean }) {
  const locked = order.paymentState === 'AWAITING_BANK' || order.paymentState === 'NEEDS_RECONCILIATION';
  const blocked = !locked && draftLines > 0;
  return {
    visible: order.allowedActions.includes('PAY'),
    disabled: blocked || confirming,
    labelKey: locked ? 'orders.pos.cart.openPayment' : 'orders.pos.cart.pay',
    reasonKey: blocked ? 'orders.pos.cart.payDraftFirst' : null,
    locked,
  };
}

/** Where a POS button leaves the page for: BH05 ("Thanh toán", "Mở màn thanh toán") or BH06 ("Xem biên lai"). */
export type PosExitTarget = 'payment' | 'receipt';

/**
 * Leaving the POS for BH05 or BH06, from the cart or the order detail dialog opened from it (PR #15 R1).
 * The draft lives only in the page, so leaving drops its unsent lines: with any, the user is asked first
 * (stay, or drop them and go on); with none, the page leaves at once. `unavailable`: the button is
 * hidden or disabled (`payAction`, or a receipt for an order that is not paid).
 */
export function posExit({ target, order, draftLines, confirming }: {
  target: PosExitTarget; order: Pick<Order, 'paymentState' | 'allowedActions'>; draftLines: number; confirming: boolean;
}): 'unavailable' | 'go' | 'ask' {
  if (target === 'payment') {
    const pay = payAction({ order, draftLines, confirming });
    if (!pay.visible || pay.disabled) return 'unavailable';
  } else if (order.paymentState !== 'PAID') {
    return 'unavailable';
  }
  return draftLines > 0 ? 'ask' : 'go';
}

/**
 * A plain left click that follows a link in this tab (PR #15 R6). Only such a click may be held for the
 * `posExit` question: Ctrl/Cmd/Shift/Alt, another button or `target="_blank"` open a new tab or window
 * (or download), which leaves this POS and its draft as they are, so the browser handles it as usual.
 */
export function isPlainLeftClick(
  event: { button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean },
  target: string | null = null,
): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
    && (target === null || target === '' || target === '_self');
}

/** Payment state of an order for its header line and the detail dialog (BL-060). */
export function paymentStateKey(order: Pick<Order, 'paymentState'>) {
  return `orders.paymentState.${order.paymentState}`;
}

// Menu (D18).

/** Lower case without Vietnamese diacritics, so "ca phe" finds "Cà phê". */
export function searchText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

/** Items to show: discontinued items are hidden; a search covers every category. */
export function visibleMenuItems(items: MenuItem[], categoryId: number | null, search: string): MenuItem[] {
  const query = searchText(search);
  return items.filter((item) => item.status !== 'DISCONTINUED'
    && (query ? searchText(item.name).includes(query) : item.categoryId === categoryId));
}

/** "Bàn B01", "P02 · Phòng Lá", "Mang đi". */
export function orderLocationView(order: Pick<Order, 'serviceType' | 'table' | 'rental'>): { key: string; values: Record<string, string> } {
  if (order.serviceType === 'DINE_IN' && order.table) return { key: 'orders.location.table', values: { code: order.table.code } };
  if (order.serviceType === 'STUDY_ROOM' && order.rental) return { key: 'orders.location.room', values: { code: order.rental.room.code, name: order.rental.room.name } };
  return { key: `orders.location.${order.serviceType}`, values: {} };
}
