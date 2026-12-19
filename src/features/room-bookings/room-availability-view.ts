import type { CellState } from './room-schedule.ts';
import type { AvailabilityCell, BusyInterval, RoomScheduleRoom } from './schemas/room-booking.schema.ts';

// What the grid shows from the availability calendars. The server decides which cells are available (V3);
// these helpers only name why a cell is not, and collect what the staff calendar returned.

/**
 * Cell states of one room. A cell is selectable exactly when the server says it is available. When it is
 * not, the clock tells whether it is behind us (`past`) or still to come (`busy`). With the walk-in option
 * (BL-057, D12) the started, available cell is `current`.
 */
export function cellStatesOf(slots: readonly AvailabilityCell[], now: Date, { allowCurrentCell = false }: { allowCurrentCell?: boolean } = {}): CellState[] {
  return slots.map((slot) => {
    const started = Date.parse(slot.startsAt) < now.getTime();
    if (!slot.available) return started ? 'past' : 'busy';
    return allowCurrentCell && started && now.getTime() < Date.parse(slot.endsAt) ? 'current' : 'free';
  });
}

export type StayContact = {
  key: string;
  roomCode: string;
  roomName: string;
  /** Present for a stay that came from a booking. */
  bookingCode: string | null;
  contactName: string;
  phone: string;
  startsAt: string;
  endsAt: string;
};

/** The "Liên hệ người đặt" panel (V6): every busy interval that carries a name and a phone, ordered by start. */
export function contactsOf(rooms: ReadonlyArray<Pick<RoomScheduleRoom, 'code' | 'name'> & { busyIntervals: BusyInterval[] }>): StayContact[] {
  return rooms
    .flatMap((room) => room.busyIntervals.flatMap((interval, index): StayContact[] => (
      interval.contactName && interval.phone
        ? [{
          key: `${room.code}:${index}:${interval.startsAt}`,
          roomCode: room.code, roomName: room.name, bookingCode: interval.bookingCode ?? null,
          contactName: interval.contactName, phone: interval.phone, startsAt: interval.startsAt, endsAt: interval.endsAt,
        }]
        : []
    )))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.roomCode.localeCompare(b.roomCode, 'vi', { numeric: true }));
}

/** Page controls under the grid (V2): only when the rooms do not fit on one page. */
export function pageNavigation({ page, totalPages }: { page: number; pageSize: number; totalItems: number; totalPages: number }) {
  return totalPages > 1 ? { page, total: totalPages } : null;
}
