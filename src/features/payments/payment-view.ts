import { liveOrdersEnabled, liveRoomsEnabled } from '../../shared/config/env.ts';
import { parsePositiveId } from '../../shared/utils/url-id.ts';
import { isEmailAddress } from './email-address.ts';
import { tableBoardFilters, tableBoardPath, tableOrderPath, withTableBoardFilters, type TableBoardFilters } from '../orders/table-sales-navigation.ts';
import { paymentFixturePolicy } from './fixtures/payment.fixture.ts';
import type {
  Payment, PaymentMethod, PaymentState, PaymentSummary, Receipt, ReconciliationReason,
} from './schemas/payment.schema.ts';

// Pure view model for BH05, BH05Reconcile and BH06. It reads the URL, maps server fields to
// buttons and translation keys (namespace `payments`) and computes the change preview, the only
// amount the client calculates (D4); the server decides every amount and every permission.

/** Where BH05 was opened from; it only chooses the "Quay lại" target and adds no server state. */
export const paymentOrigins = ['pos', 'rental', 'preparation', 'table-orders'] as const;
export type PaymentOrigin = (typeof paymentOrigins)[number];
export type PaymentEntry = {
  orderId: number; receipt: boolean; from: PaymentOrigin | null; boardFilters?: TableBoardFilters;
  paymentId?: number | null; source?: 'fixture' | 'live'; rentalId?: number; transactionId?: number;
};

export const paymentRoute = '/portal/sales/payment';
export const livePaymentRoute = '/portal/sales/live-payment';

export function canDisplayLiveQr(order: { status: string; dueAmount: number } | undefined, intentStatus: string | undefined) {
  return order?.status === 'OPEN' && order.dueAmount > 0 && intentStatus === 'PENDING';
}

/** `/portal/sales/payment?order=<id>[&from=…][&receipt=1]` (D13). */
export function paymentPath(orderId: number, from?: PaymentOrigin, receipt = false, boardFilters?: TableBoardFilters): string {
  const params = new URLSearchParams({ order: String(orderId) });
  if (from) params.set('from', from);
  if (receipt) params.set('receipt', '1');
  if (liveRoomsEnabled || liveOrdersEnabled) params.set('source', 'fixture');
  return withTableBoardFilters(`${paymentRoute}?${params.toString()}`, boardFilters);
}

export function livePaymentPath(orderId: number, from: 'pos' | 'rental', rentalId?: number, boardFilters?: TableBoardFilters) {
  const params = new URLSearchParams({ order: String(orderId), from, source: 'live' });
  if (rentalId !== undefined) params.set('rental', String(rentalId));
  return withTableBoardFilters(`${livePaymentRoute}?${params.toString()}`, boardFilters);
}

export function livePaymentSourceAllowed(entry: PaymentEntry, liveRooms: boolean, liveOrders: boolean) {
  return entry.source === 'live' && (entry.from === 'rental' ? liveRooms && entry.rentalId !== undefined : liveOrders);
}

/** The order is required; a handover link may select a collection with paymentId. */
export function parsePaymentEntry(params: { get(name: string): string | null }): PaymentEntry | null {
  const orderId = parsePositiveId(params.get('order'));
  if (orderId === null) return null;
  const from = params.get('from');
  const boardFilters = tableBoardFilters(params);
  const paymentId = params.get('paymentId');
  const source = params.get('source');
  if (source !== null && source !== 'fixture' && source !== 'live') return null;
  const rentalId = parsePositiveId(params.get('rental'));
  const transactionId = parsePositiveId(params.get('transactionId'));
  return {
    orderId, receipt: params.get('receipt') === '1', from: paymentOrigins.includes(from as PaymentOrigin) ? from as PaymentOrigin : null,
    ...(paymentId === null ? {} : { paymentId: parsePositiveId(paymentId) }),
    ...(source === null ? {} : { source }),
    ...(rentalId === null ? {} : { rentalId }),
    ...(transactionId === null ? {} : { transactionId }),
    ...(from === 'table-orders' || withTableBoardFilters(paymentRoute, boardFilters) !== paymentRoute ? { boardFilters } : {}),
  };
}

const posPath = '/portal/sales';
const rentalPath = (rentalId: number) => `/portal/study-room-bookings?rental=${rentalId}`;

/**
 * The page BH05 came from or a source-compatible sales context (Behavior 2, N16).
 */
export function returnPath(
  entry: Pick<PaymentEntry, 'from' | 'boardFilters'>,
  summary: Pick<PaymentSummary, 'order' | 'roomCharges'> | undefined,
  liveRooms = liveRoomsEnabled,
  liveOrders = liveOrdersEnabled,
): string {
  if (!summary) return tableBoardPath(entry.boardFilters);
  const { order } = summary;
  if (order.serviceType === 'STUDY_ROOM' && liveOrders) return tableBoardPath(entry.boardFilters);
  if (entry.from === 'preparation') return `/portal/preparation?order=${order.id}`;
  if (entry.from === 'table-orders' && order.serviceType === 'DINE_IN' && order.table) {
    return tableOrderPath(order.table.id, order.id, entry.boardFilters);
  }
  if (order.serviceType === 'STUDY_ROOM' && order.rental) {
    // A checked-out rental is paid from BH10; an order of a room in use belongs to the POS.
    const rentalId = order.rental.id;
    const checkedOut = summary.roomCharges.some((charge) => charge.rentalId === rentalId);
    return !liveRooms && (entry.from === 'rental' || (entry.from === null && checkedOut))
      ? rentalPath(rentalId)
      : withTableBoardFilters(`${posPath}?rental=${rentalId}`, entry.boardFilters);
  }
  if (order.serviceType === 'DINE_IN' && order.table) return withTableBoardFilters(`${posPath}?table=${order.table.id}`, entry.boardFilters);
  return withTableBoardFilters(`${posPath}?order=${order.id}`, entry.boardFilters);
}

/** Header title by context: "Thanh toán · Bàn B01", "Thanh toán lượt thuê · P01 · Phòng Mộc", "Thanh toán đơn mang đi". */
export function paymentTitle(order: PaymentSummary['order']): { key: string; values: Record<string, string> } {
  if (order.serviceType === 'DINE_IN' && order.table) return { key: 'title.DINE_IN', values: { code: order.table.code } };
  if (order.serviceType === 'STUDY_ROOM' && order.rental) return { key: 'title.STUDY_ROOM', values: { code: order.rental.room.code, name: order.rental.room.name } };
  return { key: `title.${order.serviceType}`, values: {} };
}

export const paymentStateKey = (state: PaymentState) => `state.${state}`;
export const paymentMethodKey = (method: PaymentMethod) => `method.${method}`;

/** D11: "Đủ tiền" (exactly the due amount) and the next two steps above it. */
export function quickCashAmounts(due: number, steps: readonly number[] = paymentFixturePolicy.quickAmountSteps): number[] {
  return [due, ...steps.filter((step) => step > due).slice(0, 2)];
}

const maxCashDigits = 12;

/** "200.000", "200,000", "200 000 ₫" → 200000; empty, letters or too long → null. */
export function parseCashInput(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '' || /[^\d.,\s₫]/u.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits === '' || digits.length > maxCashDigits) return null;
  return Number(digits);
}

/** A pasted value is a complete amount. Reject fractional or mixed grouping before stripping separators. */
export function parsePastedCashInput(text: string): number | null {
  const amount = text.trim().replace(/\s*₫$/u, '');
  if (!/^(?:\d+|\d{1,3}([., \u00a0\u202f])\d{3}(?:\1\d{3})*)$/u.test(amount)) return null;
  return parseCashInput(amount);
}

/**
 * The amount after a paste over the selection, shared by every cash field; null when the pasted text is
 * not an amount. The digits are joined as they were copied: "000" after "1" is 1000, not 10.
 */
export function pasteCashInput(text: string, pasted: string, start: number, end: number): number | null {
  if (parsePastedCashInput(pasted) === null) return null;
  return parseCashInput(text.slice(0, start) + pasted.replace(/\D/g, '') + text.slice(end));
}

/** The amount with thousands separators while typing ("200.000" in Vietnamese). */
export function formatCashInput(value: number | null, locale: string): string {
  if (value === null) return '';
  const numberLocale = locale === 'en' ? 'en-US' : 'vi-VN';
  return new Intl.NumberFormat(numberLocale).format(value);
}

/** P5 preview: change for the entered amount, or null while it is missing or short. */
export function changePreview(due: number, cash: number | null): number | null {
  return cash === null || cash < due ? null : cash - due;
}

export type CollectState = { disabled: boolean; reasonKey: string | null };

/** Collect buttons: the server's first blocker, then the entered cash, then a request in flight. */
export function collectState({ summary, method, cash, running }: {
  summary: Pick<PaymentSummary, 'blockers' | 'allowedActions' | 'amounts'>;
  method: PaymentMethod;
  cash: number | null;
  running: boolean;
}): CollectState {
  const [blocker] = summary.blockers;
  if (blocker) return { disabled: true, reasonKey: `blockers.${blocker}` };
  if (!summary.allowedActions.includes(method === 'CASH' ? 'PAY_CASH' : 'PAY_QR')) return { disabled: true, reasonKey: null };
  if (method === 'CASH') {
    if (cash === null) return { disabled: true, reasonKey: 'cash.enterAmount' };
    if (cash < summary.amounts.due) return { disabled: true, reasonKey: 'cash.short' };
  }
  return { disabled: running, reasonKey: null };
}

/** Reasons a recheck can settle (P15, D22); every other reconciliation goes to BL-062. */
export const recheckableReasons: readonly ReconciliationReason[] = ['ORDER_UPDATE_FAILED', 'NO_OPEN_SHIFT'];

export type ReconcileView = { titleKey: string; reasonKey: string; recheck: boolean; showReported: boolean };

/** BH05Reconcile title, explanation and footer by reason (D22). */
export function reconcileView(payment: Pick<Payment, 'method' | 'reconciliationReason'>): ReconcileView {
  const reason = payment.reconciliationReason ?? 'ORDER_UPDATE_FAILED';
  const titleKey = reason === 'ORDER_UPDATE_FAILED' && payment.method === 'CASH' ? 'reconcile.title.CASH_RECORDED' : `reconcile.title.${reason}`;
  return { titleKey, reasonKey: `reconcile.reason.${reason}`, recheck: recheckableReasons.includes(reason), showReported: reason === 'AMOUNT_MISMATCH' };
}

/** "02:15" since the QR was created; never negative. */
export function elapsedClock(fromIso: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The method selected on BH05: a pending QR always shows the transfer panel (P1, D19). */
export function effectiveMethod(selected: PaymentMethod, summary: Pick<PaymentSummary, 'activePayment'> | undefined): PaymentMethod {
  return summary?.activePayment?.status === 'PENDING' ? 'BANK_TRANSFER' : selected;
}

/** BH06 title: "Biên lai", or "Biên lai chuyển khoản" for a transfer (Figma BH06, BH06QR). */
export function receiptTitleKey(method: PaymentMethod | null) {
  return method === 'BANK_TRANSFER' ? 'receipt.titleTransfer' : 'receipt.title';
}

/** A handover link may select only a current transaction from this order's own summary. */
export function handoverPaymentState(
  paymentId: number | null,
  summary: Pick<PaymentSummary, 'activePayment' | 'unresolvedPayments'>,
): 'pending' | 'reconcile' | 'unavailable' {
  if (summary.unresolvedPayments.some((payment) => payment.id === paymentId)) return 'reconcile';
  if (summary.activePayment?.id === paymentId && summary.activePayment.status === 'PENDING') return 'pending';
  return 'unavailable';
}

/** B3: the collection BH05Reconcile opens on: the active one in reconciliation, else the first unresolved one. */
export function reconcileTarget(summary: Pick<PaymentSummary, 'activePayment' | 'unresolvedPayments'> | undefined): number | null {
  if (!summary) return null;
  if (summary.activePayment?.status === 'NEEDS_RECONCILIATION') return summary.activePayment.id;
  return summary.unresolvedPayments[0]?.id ?? null;
}

/**
 * The collection BH05 polls (P11): the summary's active one, or else the last one it watched. The
 * summary may refresh before the poll and drop a request that just settled, or name another
 * collection (a late transfer in reconciliation, PR #15 B3); while `settling` (the watched request was
 * last seen pending and its result is not shown yet) the watched id stays, so the polled detail still
 * reports the outcome and BH06 or BH05Reconcile opens.
 */
export function watchedPaymentId(current: number | null, summary: Pick<PaymentSummary, 'activePayment'> | undefined, settling = false): number | null {
  if (settling && current !== null) return current;
  return summary?.activePayment?.id ?? current;
}

/**
 * What BH05 polls (P11, PR #15 B3). `pending`: every collection any source has reported `PENDING`
 * (the summary's `activePayment` or a polled detail); `shown`: those whose result BH05 has shown.
 * A pending collection whose result is not shown yet stays watched, whatever the summary names.
 */
export type PaymentWatch = { id: number | null; pending: readonly number[]; shown: readonly number[] };
export const noWatch: PaymentWatch = { id: null, pending: [], shown: [] };

const settling = (watch: PaymentWatch, id: number | null) => id !== null && watch.pending.includes(id) && !watch.shown.includes(id);

/** Records `id` as pending, unless its result was already shown (a stale report). */
function markPending(watch: PaymentWatch, id: number): PaymentWatch {
  if (watch.pending.includes(id) || watch.shown.includes(id)) return watch;
  return { ...watch, pending: [...watch.pending, id] };
}

/** On every render: note what the summary reports pending, then follow it unless the watched collection is settling. */
export function followSummary(watch: PaymentWatch, summary: Pick<PaymentSummary, 'activePayment'> | undefined): PaymentWatch {
  const active = summary?.activePayment;
  const noted = active?.status === 'PENDING' ? markPending(watch, active.id) : watch;
  const id = watchedPaymentId(noted.id, summary, settling(noted, noted.id));
  return id === noted.id ? noted : { ...noted, id };
}

/**
 * When the polled detail of the watched collection arrives: a pending detail marks it pending; a
 * final one (`CONFIRMED`, `NEEDS_RECONCILIATION`, `CANCELLED`) of a collection known to be pending is
 * `settled` exactly once, so BH05 shows its result (BH06, BH05Reconcile, or the methods after a
 * cancel). A collection never known to be pending is never reported (BH05 opened after it finished).
 */
export function observePayment(watch: PaymentWatch, payment: Pick<Payment, 'id' | 'status'>): { watch: PaymentWatch; settled: boolean } {
  if (payment.id !== watch.id) return { watch, settled: false };
  if (payment.status === 'PENDING') return { watch: markPending(watch, payment.id), settled: false };
  if (!settling(watch, payment.id)) return { watch, settled: false };
  return { watch: { ...watch, shown: [...watch.shown, payment.id] }, settled: true };
}

const vietnamTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' });
const vietnamDay = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

/** "14:00–16:00" in Vietnam time. */
export function vietnamTimeRange(startIso: string, endIso: string): string {
  return `${vietnamTime.format(new Date(startIso))}–${vietnamTime.format(new Date(endIso))}`;
}

/** "24/10/2026" in Vietnam time. */
export function vietnamDate(iso: string): string {
  return vietnamDay.format(new Date(iso));
}

/** "24/10/2026 14:05" in Vietnam time (receipt issue time). */
export function vietnamDateTime(iso: string): string {
  return `${vietnamDate(iso)} ${vietnamTime.format(new Date(iso))}`;
}

export type ReceiptRow = { key: string; amount?: number; text?: string; strong?: boolean };

/**
 * R3: the receipt's subtotals and payment lines. Zero subtotals are left out; there is no discount
 * line (G11). Cash shows the amount handed over and the change; a transfer shows the amount
 * received and the bank reference.
 */
export function receiptRows(receipt: Pick<Receipt, 'amounts' | 'method' | 'amountReceived' | 'change' | 'bankReference'>) {
  const { amounts } = receipt;
  const totals: ReceiptRow[] = [
    ...(amounts.items > 0 ? [{ key: 'receipt.items', amount: amounts.items }] : []),
    ...(amounts.surcharges > 0 ? [{ key: 'receipt.surcharges', amount: amounts.surcharges }] : []),
    ...(amounts.roomCharge > 0 ? [{ key: 'receipt.roomCharge', amount: amounts.roomCharge }] : []),
    { key: 'receipt.total', amount: amounts.total, strong: true },
  ];
  const cash = receipt.method === 'CASH';
  const payment: ReceiptRow[] = [
    { key: cash ? 'receipt.cashReceived' : 'receipt.transferReceived', amount: receipt.amountReceived },
    { key: 'receipt.change', amount: receipt.change },
    ...(!cash && receipt.bankReference ? [{ key: 'receipt.bankReference', text: receipt.bankReference }] : []),
  ];
  return { totals, payment, internalNoteKey: 'receipt.internal' };
}

/** R6: the address a receipt is emailed to; the error key, or null when it can be sent. */
export function validateReceiptEmail(text: string, maxLength = paymentFixturePolicy.maxEmailLength): string | null {
  const value = text.trim();
  if (value === '') return 'receipt.email.required';
  if (value.length > maxLength || !isEmailAddress(value)) return 'apiErrors.INVALID_EMAIL';
  return null;
}
