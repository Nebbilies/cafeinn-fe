import type { CurrentShift } from '../../orders/schemas/order.schema.ts';
import type { FixtureAccount } from '../../room-bookings/fixture.ts';
import type { BacklogEntry, ShiftCash } from '../schemas/shift.schema.ts';

/** What closing a shift stores (S11): the count, and the drawer and backlog as they were then. */
export type FixtureShiftClosing = {
  closedAt: string; countedCash: number; explanation: string | null; cash: ShiftCash; backlog: BacklogEntry[];
};

/** CA_QUAY. Opening cash is derived (CL-23): what the previous shift counted plus the top-up. */
export type FixtureShift = {
  id: number;
  previousShiftId: number | null;
  employeeId: number;
  employeeName: string;
  openedAt: string;
  handoverCash: number;
  topUp: number;
  closing: FixtureShiftClosing | null;
};

/** CA_QUAY has no code; "Ca 01" is formatted from its id. */
export const shiftCode = (id: number) => `Ca ${String(id).padStart(2, '0')}`;

const openingCashOf = (shift: FixtureShift) => shift.handoverCash + shift.topUp;

const cashWithoutMovements = (opening: number): ShiftCash => ({
  opening, cashCollected: 0, cashInReconciliation: 0, cashRefunded: 0, expected: opening, transferCollected: 0, transferRefunded: 0, collectionCount: 0,
});

/** GET /cashier-shifts/current. */
export function currentShiftDto({ current }: Pick<ShiftFixtureState, 'current'>): CurrentShift['shift'] {
  return current && {
    id: current.id, code: shiftCode(current.id), openedAt: current.openedAt, employeeName: current.employeeName, openingCash: openingCashOf(current),
  };
}

/**
 * Every cashier shift of the counter, open and closed (docs/refunds-and-shifts.md, "Shared fixture
 * state"). All shift gates read `current`, and `open` and `close` are its only writers, so at most
 * one shift is ever open (S1). The stores check a request first and report it with their own error
 * codes; the errors thrown here only guard against a missing check.
 */
export function createShiftFixtureState({ nowIso, account }: { nowIso: () => string; account: () => FixtureAccount }) {
  const shifts: FixtureShift[] = [];
  const current = () => shifts.find((shift) => shift.closing === null) ?? null;
  const latestClosed = () => shifts.findLast((shift) => shift.closing !== null) ?? null;

  return {
    shifts,
    get current() { return current(); },
    get latestClosed() { return latestClosed(); },
    /** The last shift opened, whether or not it is still open. */
    get latest() { return shifts.at(-1) ?? null; },
    openingCashOf,

    /** `at` and `by` are for seeded shifts; otherwise the signed-in account opens it now. */
    open({ topUp, at = nowIso(), by = account() }: { topUp: number; at?: string; by?: FixtureAccount }): FixtureShift {
      if (current()) throw new Error('A shift is already open.');
      const previous = latestClosed();
      const shift: FixtureShift = {
        id: shifts.length + 1, previousShiftId: previous?.id ?? null, employeeId: by.id, employeeName: by.name, openedAt: at,
        handoverCash: previous?.closing?.countedCash ?? 0, topUp, closing: null,
      };
      shifts.push(shift);
      return shift;
    },

    /** Without `cash` and `backlog`, the shift closes as one without movements and unfinished work. */
    close({ at = nowIso(), cash, backlog = [], ...counted }: Pick<FixtureShiftClosing, 'countedCash' | 'explanation'>
      & Partial<Pick<FixtureShiftClosing, 'cash' | 'backlog'>> & { at?: string }): FixtureShift {
      const shift = current();
      if (!shift) throw new Error('No shift is open.');
      shift.closing = { ...counted, closedAt: at, cash: cash ?? cashWithoutMovements(openingCashOf(shift)), backlog };
      return shift;
    },
  };
}

export type ShiftFixtureState = ReturnType<typeof createShiftFixtureState>;
