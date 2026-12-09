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
export type Draft = { lines: DraftLine[]; nextKey: number };
export type DraftAction =
  | { type: 'add'; item: Pick<MenuItem, 'id' | 'name' | 'unitPrice'> }
  | { type: 'increment' | 'decrement' | 'remove'; key: number }
  | { type: 'setOptions'; key: number; ice: IceOption; note: string }
  /** A confirmation succeeded: only the lines it sent leave the draft. */
  | { type: 'sent'; keys: readonly number[] }
  | { type: 'clear' };

export const emptyDraft: Draft = { lines: [], nextKey: 1 };
export const maxDraftQuantity = 99;
/** Room left for the ice text and its separator in the 255-character `ghi_chu` (D4). */
export const maxDraftNoteLength = 230;

const plain = (line: DraftLine) => line.ice === 'NORMAL' && line.note.trim() === '';

export function draftReducer(draft: Draft, action: DraftAction): Draft {
  const update = (key: number, change: (line: DraftLine) => DraftLine | null) => ({
    ...draft,
    lines: draft.lines.flatMap((line) => {
      if (line.key !== key) return [line];
      const next = change(line);
      return next ? [next] : [];
    }),
  });
  switch (action.type) {
    case 'add': {
      // D5: a tap on an item already in the draft without options adds a unit to that line.
      const same = draft.lines.find((line) => line.menuItemId === action.item.id && plain(line));
      if (same) return update(same.key, (line) => ({ ...line, quantity: Math.min(maxDraftQuantity, line.quantity + 1) }));
      const line: DraftLine = { key: draft.nextKey, menuItemId: action.item.id, name: action.item.name, unitPrice: action.item.unitPrice, quantity: 1, ice: 'NORMAL', note: '' };
      return { lines: [...draft.lines, line], nextKey: draft.nextKey + 1 };
    }
    case 'increment': return update(action.key, (line) => ({ ...line, quantity: Math.min(maxDraftQuantity, line.quantity + 1) }));
    case 'decrement': return update(action.key, (line) => ({ ...line, quantity: Math.max(1, line.quantity - 1) }));
    case 'remove': return update(action.key, () => null);
    case 'setOptions': return update(action.key, (line) => ({ ...line, ice: action.ice, note: action.note.slice(0, maxDraftNoteLength) }));
    case 'sent': return { ...draft, lines: draft.lines.filter((line) => !action.keys.includes(line.key)) };
    case 'clear': return { ...draft, lines: [] };
  }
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
  return sameContext(sentFrom, current);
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

// Sent lines (R8a).

export type SentLineChange = { quantity: number; disabled: boolean };

/**
 * − and remove for a sent line with unprepared units on an order the server lets us change; null
 * hides both. "Remove" sets the lowest allowed quantity. While a change of the line is in flight,
 * both are disabled: the request carries an absolute quantity.
 */
export function sentLineActions(
  order: Pick<Order, 'allowedActions'>,
  item: Pick<OrderItem, 'quantity' | 'minQuantity'>,
  pending: boolean,
): { decrease: SentLineChange; remove: SentLineChange } | null {
  if (!order.allowedActions.includes('CHANGE_ITEMS') || item.quantity <= item.minQuantity) return null;
  return {
    decrease: { quantity: item.quantity - 1, disabled: pending },
    remove: { quantity: item.minQuantity, disabled: pending },
  };
}

/** Status text of a sent line: "Chưa làm", "1/2 đã làm", "Đã làm", "Đã hủy". */
export function lineStatusView(item: Pick<OrderItem, 'status' | 'quantity' | 'preparedQuantity' | 'cancelledQuantity'>): { key: string; values: Record<string, number> } {
  if (item.status === 'PENDING' && item.preparedQuantity > 0) {
    return { key: 'orders.lineStatus.partial', values: { prepared: item.preparedQuantity, total: item.quantity - item.cancelledQuantity } };
  }
  return { key: `orders.lineStatus.${item.status}`, values: {} };
}

// Confirmation (R2, R7).

export type ConfirmState = { disabled: boolean; reasonKey: string | null };

export function confirmState({ shiftOpen, context, contextEnded = false, draftCount, order }: {
  /** undefined while the shift is loading: the server decides then. */
  shiftOpen: boolean | undefined;
  context: PosContext | null;
  /** The rental of a room context is no longer in use. */
  contextEnded?: boolean;
  draftCount: number;
  order: Pick<Order, 'allowedActions' | 'status'> | null;
}): ConfirmState {
  if (context === null) return { disabled: true, reasonKey: 'orders.pos.confirm.noContext' };
  if (contextEnded) return { disabled: true, reasonKey: 'orders.pos.room.ended' };
  if (shiftOpen === false) return { disabled: true, reasonKey: 'orders.pos.shift.closed' };
  if (order && !order.allowedActions.includes('ADD_ITEMS')) return { disabled: true, reasonKey: order.status === 'PAID' ? 'orders.pos.confirm.orderPaid' : 'orders.pos.confirm.orderClosed' };
  if (draftCount === 0) return { disabled: true, reasonKey: 'orders.pos.confirm.emptyDraft' };
  return { disabled: false, reasonKey: null };
}

/** Payment state of an order for its header line and the detail dialog. */
export function paymentStatusKey(order: Pick<Order, 'status'>) {
  return `orders.paymentStatus.${order.status}`;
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
