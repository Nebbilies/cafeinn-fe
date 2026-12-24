import { livePreparationEnabled, liveRoomsEnabled } from '../../shared/config/env.ts';
import { formatCashInput, parsePastedCashInput, pasteCashInput, paymentPath } from '../payments/index.ts';
import type { BacklogEntry, BacklogKind } from './schemas/shift.schema.ts';

// Pure view model for BH01, BH11 and BH12. The client calculates only the opening-cash preview and
// the difference while typing; the server decides the stored amounts.

export const shiftsRoute = '/portal/shifts';

export function openShiftPath(source: 'live' | 'fixture') {
  return shiftsRoute + '?source=' + source;
}

/** An amount being typed. A refused paste keeps the old text and is flagged, because stripping "1.5" would give 15. */
export type AmountField = { text: string; invalidPaste: boolean };

export function typedAmount(text: string): AmountField {
  return { text, invalidPaste: false };
}

export function formattedAmount(field: AmountField, locale: string): AmountField {
  const amount = amountOf(field);
  return amount === null ? field : typedAmount(formatCashInput(amount, locale));
}

/** Preserve digit positions when replacing part of a valid amount, including leading zeros from the clipboard. */
export function pastedAmount(current: string, pasted: string, start: number, end: number, locale: string): AmountField {
  const pastedValue = parsePastedCashInput(pasted);
  const prefix = current.slice(0, start);
  const suffix = current.slice(end);
  if (pastedValue === null) return { text: current, invalidPaste: true };

  const value = parsePastedCashInput(current) === null
    ? parsePastedCashInput(prefix + pasted.trim() + suffix)
    : pasteCashInput(current, pasted, start, end);
  return value === null ? { text: current, invalidPaste: true } : typedAmount(formatCashInput(value, locale));
}

export const amountOf = (field: AmountField): number | null => (field.invalidPaste ? null : parsePastedCashInput(field.text));
export const amountInvalid = (field: AmountField) => field.invalidPaste || (field.text.trim() !== '' && amountOf(field) === null);

/** BH01 quick amounts. */
export const quickTopUps = [0, 100_000, 500_000] as const;

/** S3 preview; the server adds the two again when the shift opens. */
export const openingCash = (handover: number, topUp: number | null) => (topUp === null ? null : handover + topUp);

/** S9: counted − expected; negative when cash is missing. */
export const cashDifference = (expected: number, counted: number | null) => (counted === null ? null : counted - expected);

/** "−5.000 ₫", "+5.000 ₫", "0 ₫": the sign never depends on color alone. */
export function signedMoney(value: number, format: (amount: number) => string): string {
  if (value === 0) return format(0);
  return `${value < 0 ? '−' : '+'}${format(Math.abs(value))}`;
}

export type CashChange = { from: number; to: number };

/** S10: expected cash that moved since the form loaded or was last confirmed; null while it is the same. */
export const expectedCashChange = (confirmed: number, expected: number): CashChange | null => (confirmed === expected ? null : { from: confirmed, to: expected });

export const backlogConfirmed = (backlogKeys: readonly string[], confirmedKeys: readonly string[]) => backlogKeys.every((key) => confirmedKeys.includes(key));

/**
 * "Xác nhận đóng ca". The confirmation holds for the entries that were listed then: a new entry
 * needs a new confirmation (S8), an entry that was finished meanwhile does not. New expected cash
 * has to be confirmed too, whether the server or the form's own refetch brought it (S10).
 */
export function closeState({ counted, invalid, cashChange, backlogKeys, confirmedKeys, running }: {
  counted: number | null; invalid: boolean; cashChange: CashChange | null; backlogKeys: readonly string[]; confirmedKeys: readonly string[]; running: boolean;
}): { disabled: boolean; reasonKey: string | null } {
  if (invalid) return { disabled: true, reasonKey: 'amount.invalid' };
  if (counted === null) return { disabled: true, reasonKey: 'close.enterCount' };
  if (cashChange) return { disabled: true, reasonKey: 'close.confirmTotals' };
  if (!backlogConfirmed(backlogKeys, confirmedKeys)) return { disabled: true, reasonKey: 'close.confirmFirst' };
  return { disabled: running, reasonKey: null };
}

export const maxExplanationLength = 255;

/** S9; null when the explanation can be sent. */
export function explanationError(text: string): string | null {
  const length = text.trim().length;
  if (length === 0) return 'difference.required';
  return length > maxExplanationLength ? 'difference.tooLong' : null;
}

const kindOrder: readonly BacklogKind[] = ['ORDER', 'RENTAL', 'PAYMENT', 'REFUND'];

export function backlogGroups(entries: readonly BacklogEntry[]): { kind: BacklogKind; entries: BacklogEntry[] }[] {
  return kindOrder.map((kind) => ({ kind, entries: entries.filter((entry) => entry.kind === kind) })).filter((group) => group.entries.length > 0);
}

export const backlogKindKey = (kind: BacklogKind) => `backlog.kind.${kind}`;
export const backlogStateKey = (entry: Pick<BacklogEntry, 'kind' | 'state'>) => `backlog.state.${entry.kind}.${entry.state}`;

/** The place next to the code; a walk-in rental has its room code as its code, which is not repeated. */
export function entryLocation({ code, location }: Pick<BacklogEntry, 'code' | 'location'>): string | null {
  const prefix = `${code} · `;
  if (location?.startsWith(prefix)) return location.slice(prefix.length);
  return location?.replaceAll(' · ', ' ') ?? null;
}

/**
 * The screen that resolves an entry; null while there is none (money without an order and refunds, BL-062),
 * and for a fixture rental while the backend serves rooms (`liveRooms`, N16): its id would open another rental.
 */
export function entryHref(entry: BacklogEntry, liveRooms = liveRoomsEnabled): string | null {
  switch (entry.kind) {
    case 'ORDER': return entry.state === 'PAID'
      ? livePreparationEnabled ? null : `/portal/preparation?order=${entry.targetId}`
      : paymentPath(entry.targetId);
    case 'RENTAL': return liveRooms ? null : `/portal/study-room-bookings?rental=${entry.targetId}`;
    case 'PAYMENT': return entry.order && `${paymentPath(entry.order.id)}&paymentId=${entry.targetId}`;
    case 'REFUND': return null;
  }
}

const vietnamTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh' });
const vietnamDay = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

/** Include the date for shifts opened or closed on another day. */
export function formatShiftTime(iso: string): string {
  const date = new Date(iso);
  return `${vietnamTime.format(date)} (${vietnamDay.format(date)})`;
}
