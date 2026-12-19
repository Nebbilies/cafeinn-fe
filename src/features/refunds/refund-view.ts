import { parsePositiveId } from '../../shared/utils/url-id.ts';
import type { PaymentMethod } from '../payments/schemas/payment.schema.ts';
import { refundFilterSchema, type RefundFilter, type RefundItem, type RefundRequest, type RefundSource, type RefundSourceKind } from './schemas/refund.schema.ts';

// Pure view model of the refund screens (docs/refunds-and-shifts.md, Behavior). The server decides
// refundable amounts, permissions and actions; this module only adds up chosen units for the label
// and explains why a button is disabled.

export const maxRefundTextLength = 255;

export type RefundStatusView = { key: string; color: string; noteKey: string | null };

/** D15/D20: "Chờ xử lý" is a refund in progress or refused by the bank, never a rejection. */
export function refundStatusView({ status, processing }: Pick<RefundRequest, 'status' | 'processing'>): RefundStatusView {
  if (processing) return { key: 'status.PROCESSING', color: 'var(--cafe-status-warning)', noteKey: status === 'FAILED' ? 'status.notes.FAILED' : 'status.notes.PENDING' };
  switch (status) {
    case 'PENDING_APPROVAL': return { key: 'status.PENDING_APPROVAL', color: 'var(--cafe-status-warning)', noteKey: null };
    case 'APPROVED': return { key: 'status.APPROVED', color: 'var(--cafe-status-info)', noteKey: null };
    case 'COMPLETED': return { key: 'status.COMPLETED', color: 'var(--cafe-status-success)', noteKey: null };
    default: return { key: 'status.REJECTED', color: 'var(--cafe-status-error)', noteKey: null };
  }
}

export const sourceKindKey = (kind: RefundSourceKind | 'COLLECTION') => `sources.${kind}`;

const translatedSourceKinds: readonly string[] = ['ITEMS', 'SURCHARGE', 'ROOM_CHARGE', 'COLLECTION'];

/**
 * What to show for a refund source: the text comes from its kind, in the user's language. The server's
 * label adds only a name (a surcharge, a room) and is the whole text for a kind with no translation.
 */
export function sourceView(source: { kind: RefundSourceKind | 'COLLECTION'; label: string }): { key: string | null; detail: string | null } {
  const label = source.label.trim() || null;
  if (!translatedSourceKinds.includes(source.kind)) return { key: null, detail: label };
  return { key: sourceKindKey(source.kind), detail: source.kind === 'SURCHARGE' || source.kind === 'ROOM_CHARGE' ? label : null };
}

/** One line of text for a source, in the language of `t`: "Phụ thu · Acoustic". */
export function sourceText(source: { kind: RefundSourceKind | 'COLLECTION'; label: string }, t: (key: string) => string): string {
  const { key, detail } = sourceView(source);
  return [key === null ? null : t(key), detail].filter(Boolean).join(' · ');
}

export type ItemChoice = Pick<RefundItem, 'orderItemId' | 'preparedQuantity' | 'unpreparedQuantity'>;

/** F5: the amount of the chosen units, from their unit prices; the field cannot be edited. */
export function amountFromItems(items: RefundSource['items'], choices: ItemChoice[]): number {
  return choices.reduce((sum, choice) => {
    const item = items.find((candidate) => candidate.orderItemId === choice.orderItemId);
    return sum + (item ? (choice.preparedQuantity + choice.unpreparedQuantity) * item.unitPrice : 0);
  }, 0);
}

/** The lines actually chosen, as the request sends them. */
export const chosenItems = (choices: ItemChoice[]) => choices.filter((choice) => choice.preparedQuantity + choice.unpreparedQuantity > 0);

export type FormMode = 'items' | 'amount';

/** Only the items source chooses units; "Số tiền khác" and the other sources take an amount (D25). */
export const formMode = (source: Pick<RefundSource, 'kind'>, mode: FormMode): FormMode => (source.kind === 'ITEMS' ? mode : 'amount');

export type RequestState = { amount: number; disabled: boolean; reasonKey: string | null };

function reasonCheck(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'request.reasons.reasonRequired';
  return trimmed.length > maxRefundTextLength ? 'request.reasons.reasonTooLong' : null;
}

const state = (amount: number, reasonKey: string | null): RequestState => ({ amount, disabled: reasonKey !== null, reasonKey });

/** BH07: the amount the submit button repeats, and the first reason it is disabled. */
export function requestState({ source, mode, choices, amount, reason, canRequest }: {
  source: RefundSource | null; mode: FormMode; choices: ItemChoice[]; amount: number | null; reason: string; canRequest: boolean;
}): RequestState {
  if (!canRequest) return state(0, 'request.reasons.noPermission');
  if (!source) return state(0, 'request.reasons.chooseSource');
  if (source.refundable === 0) return state(0, 'request.reasons.nothingLeft');
  if (formMode(source, mode) === 'items') {
    const chosen = chosenItems(choices);
    const unavailable = chosen.some((choice) => {
      const item = source.items.find((candidate) => candidate.orderItemId === choice.orderItemId);
      return !item || choice.preparedQuantity > item.preparedAvailable || choice.unpreparedQuantity > item.unpreparedAvailable;
    });
    if (unavailable) return state(0, 'request.reasons.itemsUnavailable');
    const total = amountFromItems(source.items, chosen);
    if (total === 0) return state(0, 'request.reasons.chooseItems');
    if (total > source.refundable) return state(total, 'request.reasons.amountTooHigh');
    return state(total, reasonCheck(reason));
  }
  if (amount === null || !Number.isSafeInteger(amount) || amount < 1) return state(0, 'request.reasons.enterAmount');
  if (amount > source.refundable) return state(amount, 'request.reasons.amountTooHigh');
  return state(amount, reasonCheck(reason));
}

/**
 * F20: the amount a collection in reconciliation actually brought in, which is what it refunds in full:
 * the bank's amount when it differs. The server checks the same amount.
 */
export const collectionAmount = (payment: { amount: number; reportedAmount: number | null }) => payment.reportedAmount ?? payment.amount;

/** F20: a collection is refunded in full, so only the permission and the reason can stop the request. */
export function collectionRequestState({ amount, reason, canRequest }: { amount: number; reason: string; canRequest: boolean }): RequestState {
  if (!canRequest) return state(amount, 'request.reasons.noPermission');
  return state(amount, reasonCheck(reason));
}

/** F1: "Đề nghị điều chỉnh" needs `refunds.request`; without it the button says why. */
export function refundEntryState(permissions: readonly string[] | undefined): { disabled: boolean; reasonKey: string | null } {
  return permissions?.includes('refunds.request') ? { disabled: false, reasonKey: null } : { disabled: true, reasonKey: 'request.reasons.noPermission' };
}

export type RefundFilters = { status: RefundFilter; search: string; page: number; request: number | null };

/** AD05 and the sales list keep their filters and the open request in the URL. */
export function refundFiltersFromUrl(params: { get(name: string): string | null }, defaultStatus: RefundFilter): RefundFilters {
  const status = refundFilterSchema.safeParse(params.get('status'));
  return {
    status: status.success ? status.data : defaultStatus,
    search: params.get('search') ?? '',
    page: parsePositiveId(params.get('page')) ?? 1,
    request: parsePositiveId(params.get('request')),
  };
}

export function refundFiltersToUrl(filters: RefundFilters, defaultStatus: RefundFilter): string {
  const params = new URLSearchParams();
  if (filters.status !== defaultStatus) params.set('status', filters.status);
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.page > 1) params.set('page', String(filters.page));
  if (filters.request !== null) params.set('request', String(filters.request));
  return params.toString();
}

/** D21: cash or a manual transfer for every refund; the original method is preselected. */
export function executionChoices(request: { payment: { method: PaymentMethod } }): { methods: PaymentMethod[]; defaultMethod: PaymentMethod } {
  return { methods: ['CASH', 'BANK_TRANSFER'], defaultMethod: request.payment.method };
}

/** "Thu ròng": collected minus completed refunds. */
export const netAmount = (collected: number, refunded: number) => Math.max(0, collected - refunded);

export type DecisionState = { approve: boolean; reject: boolean; withdraw: boolean; ownRequest: boolean };

/** AD05 (F6, F7, F18): what the server allows; the requester's own pending request explains the disabled buttons. */
export function decisionState(request: Pick<RefundRequest, 'status' | 'requestedBy' | 'allowedActions'>, accountId: number | undefined): DecisionState {
  return {
    approve: request.allowedActions.includes('APPROVE'),
    reject: request.allowedActions.includes('REJECT'),
    withdraw: request.allowedActions.includes('WITHDRAW'),
    ownRequest: request.status === 'PENDING_APPROVAL' && request.requestedBy.id === accountId,
  };
}

/** F7: a basis of 1–255 characters for every decision. */
export function basisError(basis: string): string | null {
  const trimmed = basis.trim();
  if (!trimmed) return 'decision.basisRequired';
  return trimmed.length > maxRefundTextLength ? 'decision.basisTooLong' : null;
}

export const maxBankReferenceLength = 50;

/** F12: a successful transfer needs the bank's reference, 1–50 characters. */
export function bankReferenceError(reference: string): string | null {
  const trimmed = reference.trim();
  if (!trimmed) return 'result.bankReferenceRequired';
  return trimmed.length > maxBankReferenceLength ? 'result.bankReferenceTooLong' : null;
}

const vietnamTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const vietnamDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });

/** "10:05 16/12/2026" in the cafe's time zone, whatever the device's. */
export function formatRefundTime(iso: string): string {
  const date = new Date(iso);
  return `${vietnamTime.format(date)} ${vietnamDate.format(date)}`;
}
