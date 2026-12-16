import type { FixtureAccount } from '../../room-bookings/fixture.ts';

/** What closing a shift stores (S11). */
export type FixtureShiftClosing = { closedAt: string; countedCash: number; explanation: string | null };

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
    openingCashOf: (shift: FixtureShift) => shift.handoverCash + shift.topUp,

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

    close({ at = nowIso(), ...result }: Omit<FixtureShiftClosing, 'closedAt'> & { at?: string }): FixtureShift {
      const shift = current();
      if (!shift) throw new Error('No shift is open.');
      shift.closing = { ...result, closedAt: at };
      return shift;
    },
  };
}

export type ShiftFixtureState = ReturnType<typeof createShiftFixtureState>;
