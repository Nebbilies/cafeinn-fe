// Pure scheduling helpers for the room grid. All calendar math uses Vietnam time
// (Asia/Ho_Chi_Minh, UTC+7 without daylight saving) regardless of the device time zone.

export const vietnamTimeZone = 'Asia/Ho_Chi_Minh';
const vietnamOffsetMinutes = 7 * 60;
const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

/** Calendar date in Vietnam, `YYYY-MM-DD`. */
export type LocalDate = string;
export type Interval = { start: string; end: string };
export type OpeningHours = { opensAt: string; closesAt: string; slotMinutes: number };
export type BookingWindow = { firstDate: LocalDate; lastDate: LocalDate };
export type DaySlot = { index: number; startMinutes: number; endMinutes: number; label: string };
/** `current` (the started cell, free) only appears with `allowCurrentCell` (staff walk-in, D12). */
export type CellState = 'free' | 'busy' | 'past' | 'current';
export type RoomStatus = 'ACTIVE' | 'MAINTENANCE';

const datePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: vietnamTimeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function vietnamParts(instant: Date) {
  const parts = Object.fromEntries(datePartsFormatter.formatToParts(instant).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function vietnamDate(instant: Date): LocalDate {
  return vietnamParts(instant).date;
}

/** Minutes since midnight in Vietnam. */
export function vietnamMinutes(instant: Date): number {
  return vietnamParts(instant).minutes;
}

export function parseTime(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return Number.NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 24 && minutes < 60 ? hours * 60 + minutes : Number.NaN;
}

export function formatTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function isLocalDate(value: string | null | undefined): value is LocalDate {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return new Date(`${value}T00:00:00.000Z`).toISOString().startsWith(value);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * dayMs).toISOString().slice(0, 10);
}

/** ISO instant for a Vietnam date and minutes since midnight. */
export function toInstant(date: LocalDate, minutes: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + (minutes - vietnamOffsetMinutes) * minuteMs).toISOString();
}

/** `24/10/2026`, the date format used across the design in both languages. */
export function formatLocalDate(date: LocalDate): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

/** `14:00–16:00` in Vietnam time. */
export function formatTimeRange(start: string, end: string): string {
  return `${formatTime(vietnamMinutes(new Date(start)))}–${formatTime(vietnamMinutes(new Date(end)))}`;
}

/** Minutes from midnight of `date` (Vietnam) to an instant; may be negative or exceed a day. */
export function minutesIntoDay(date: LocalDate, instant: string): number {
  return (Date.parse(instant) - Date.parse(toInstant(date, 0))) / minuteMs;
}

export function daySlots({ opensAt, closesAt, slotMinutes }: OpeningHours): DaySlot[] {
  const open = parseTime(opensAt);
  const close = parseTime(closesAt);
  const slots: DaySlot[] = [];
  for (let start = open, index = 0; start + slotMinutes <= close; start += slotMinutes, index += 1) {
    slots.push({ index, startMinutes: start, endMinutes: start + slotMinutes, label: formatTime(start) });
  }
  return slots;
}

/** Half-open `[start, end)` overlap: touching intervals do not overlap. */
export function intervalsOverlap(a: Interval, b: Interval): boolean {
  return Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
}

export function bookingWindow(today: LocalDate, horizonDays: number): BookingWindow {
  return { firstDate: today, lastDate: addDays(today, horizonDays - 1) };
}

export function isDateInWindow(date: LocalDate, window: BookingWindow): boolean {
  return date >= window.firstDate && date <= window.lastDate;
}

export type CellRef = { roomId: number; index: number };
/** `walkInOnly`: the range starts at the current cell, so only a walk-in check-in can use it (R6). */
export type Selection = { roomId: number; startIndex: number; endIndex: number; walkInOnly?: true };
export type SelectionError = 'UNAVAILABLE_CELL' | 'RANGE_UNAVAILABLE';
export type SelectionState = { anchor: CellRef | null; selection: Selection | null; error: SelectionError | null };
export type SelectionContext = { cells: readonly CellState[] };

export const emptySelection: SelectionState = { anchor: null, selection: null, error: null };

const rejected = (error: SelectionError): SelectionState => ({ anchor: null, selection: null, error });

/**
 * Two-tap selection: the first tap anchors a start cell, the second tap in the same room
 * completes the range. A tap after a complete selection, or in another room, starts again.
 * `context.cells` must describe the room of the tapped cell.
 */
export function selectCell(state: SelectionState, cell: CellRef, context: SelectionContext): SelectionState {
  const anchor = state.selection ? null : state.anchor;
  const selectable = (index: number) => context.cells[index] === 'free' || context.cells[index] === 'current';
  if (!anchor || anchor.roomId !== cell.roomId) {
    return selectable(cell.index) ? { anchor: cell, selection: null, error: null } : rejected('UNAVAILABLE_CELL');
  }
  const startIndex = Math.min(anchor.index, cell.index);
  const endIndex = Math.max(anchor.index, cell.index);
  // Only the first cell may be the current one (a walk-in starts now, R6).
  const walkIn = context.cells[startIndex] === 'current';
  for (let index = startIndex; index <= endIndex; index += 1) {
    if (context.cells[index] !== 'free' && !(walkIn && index === startIndex)) return rejected('RANGE_UNAVAILABLE');
  }
  // A walk-in is billed with the minimum (R6). A booking may be shorter than the room minimum too (B10).
  if (walkIn) return { anchor: null, selection: { roomId: cell.roomId, startIndex, endIndex, walkInOnly: true }, error: null };
  return { anchor: null, selection: { roomId: cell.roomId, startIndex, endIndex }, error: null };
}

export function selectionRange(selection: Selection, date: LocalDate, slots: readonly DaySlot[]) {
  const startMinutes = slots[selection.startIndex].startMinutes;
  const endMinutes = slots[selection.endIndex].endMinutes;
  return {
    start: toInstant(date, startMinutes),
    end: toInstant(date, endMinutes),
    startTime: formatTime(startMinutes),
    endTime: formatTime(endMinutes),
    minutes: endMinutes - startMinutes,
  };
}

/** Advisory estimate in whole VND; the rate is fixed by the backend at check-in. */
export function estimatePrice(hourlyRate: number, minutes: number): number {
  return Math.round((hourlyRate * minutes) / 60);
}

/**
 * Advisory price of one selection, shared by every summary (B10, D45): the server's estimate when the
 * room carries one (V4), otherwise the rate over the selected minutes, at least the room minimum.
 * `belowMinimum` tells the summary to say that billing uses the minimum.
 */
export function estimateSelection(
  room: { hourlyRate: number; minimumDurationMinutes?: number; estimate?: { amount: number } | null },
  minutes: number,
): { amount: number; belowMinimum: boolean } {
  const minimum = room.minimumDurationMinutes ?? 0;
  return {
    amount: room.estimate?.amount ?? estimatePrice(room.hourlyRate, Math.max(minutes, minimum)),
    belowMinimum: minutes < minimum,
  };
}

/** True when both times are `HH:MM`, start before end, and the range has not started yet (what a guest request may send, V1). */
export function isRequestableWindow(date: LocalDate, startTime: string, endTime: string, now: Date): boolean {
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return false;
  const start = parseTime(startTime);
  const end = parseTime(endTime);
  return Number.isFinite(start) && Number.isFinite(end) && start < end && Date.parse(toInstant(date, start)) >= now.getTime();
}

export function roomsForGuests<T extends { capacity: number }>(rooms: readonly T[], guests: number): T[] {
  return rooms.filter((room) => room.capacity >= guests);
}

export function maxGuestCount(rooms: readonly { capacity: number }[]): number {
  return Math.max(1, ...rooms.map((room) => room.capacity));
}

export type RequestedSlotFailure =
  | 'INVALID_TIME_RANGE' | 'OUTSIDE_WINDOW' | 'PAST' | 'UNAVAILABLE' | 'CAPACITY_EXCEEDED';

type RequestedSlot = {
  /** The room as the availability calendar returned it: its cells say what is available. */
  room: { capacity: number; slots: readonly { startsAt: string; endsAt: string; available: boolean }[] };
  date: LocalDate;
  startTime: string;
  endTime: string;
  guests: number;
  hours: OpeningHours;
  window: BookingWindow;
  now: Date;
};

/** Checks a slot restored from the URL (KH08) before showing it as bookable. */
export function validateRequestedSlot(request: RequestedSlot):
  | { ok: true; start: string; end: string; minutes: number }
  | { ok: false; reason: RequestedSlotFailure } {
  const { room, date, hours, now } = request;
  const start = parseTime(request.startTime);
  const end = parseTime(request.endTime);
  const open = parseTime(hours.opensAt);
  const close = parseTime(hours.closesAt);
  const aligned = (minutes: number) => (minutes - open) % hours.slotMinutes === 0;
  if (!isLocalDate(date) || !(start < end) || start < open || end > close || !aligned(start) || !aligned(end)) {
    return { ok: false, reason: 'INVALID_TIME_RANGE' };
  }
  if (!isDateInWindow(date, request.window)) return { ok: false, reason: 'OUTSIDE_WINDOW' };
  if (!Number.isInteger(request.guests) || request.guests < 1 || request.guests > room.capacity) return { ok: false, reason: 'CAPACITY_EXCEEDED' };
  const interval = { start: toInstant(date, start), end: toInstant(date, end) };
  if (Date.parse(interval.start) < now.getTime()) return { ok: false, reason: 'PAST' };
  if (room.slots.some((cell) => intervalsOverlap(interval, { start: cell.startsAt, end: cell.endsAt }) && !cell.available)) return { ok: false, reason: 'UNAVAILABLE' };
  return { ok: true, ...interval, minutes: end - start };
}
