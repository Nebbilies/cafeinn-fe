import type { PaymentFixtureState } from '../../payments/fixture.ts';
import type { CurrentShift } from '../../orders/schemas/order.schema.ts';
import type {
  CloseShiftInput, ClosedShift, ClosingPreview, LatestClosedShift, OpenShiftInput, OpeningPreview,
} from '../schemas/shift.schema.ts';
import { shiftBacklog } from './shift-backlog.ts';
import { shiftCashOf } from './shift-cash.ts';
import { ShiftError } from './shift-error.ts';
import { currentShiftDto, shiftCode, type FixtureShift } from './shift-fixture-state.ts';

const maxExplanationLength = 255;
const isMoney = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Closes the open shift with exactly what the drawer should hold: the demo flag and the bank demo. */
export function closeShiftAsExpected(state: PaymentFixtureState) {
  const { shift } = state.pos;
  if (!shift.current) return;
  const cash = shiftCashOf(state, shift.current.id);
  shift.close({ countedCash: cash.expected, explanation: null, cash, backlog: shiftBacklog(state) });
}

/**
 * In-memory stand-in for the cashier shift endpoints (docs/refunds-and-shifts.md). Every check runs
 * before the first write, so a rejected request changes nothing; the backend remains the authority.
 */
export function createShiftStore(state: PaymentFixtureState, { consumeFailFlag = () => false }: { consumeFailFlag?: () => boolean } = {}) {
  const { shift: shifts } = state.pos;
  const replay = state.replayFor('shift', (status, code) => new ShiftError(status, code));

  function openingPreview(): OpeningPreview {
    const previous = shifts.latestClosed;
    return {
      previous: previous && { id: previous.id, code: shiftCode(previous.id), employeeName: previous.employeeName, closedAt: previous.closing!.closedAt },
      handoverCash: previous?.closing?.countedCash ?? 0,
      backlog: shiftBacklog(state),
    };
  }

  function closingPreview(shift: FixtureShift): ClosingPreview {
    return {
      shift: { id: shift.id, code: shiftCode(shift.id), employeeName: shift.employeeName, openedAt: shift.openedAt },
      cash: shiftCashOf(state, shift.id),
      backlog: shiftBacklog(state),
    };
  }

  /** The stored record (S12): a later settlement or finished order does not rewrite it. */
  function closedDto(shift: FixtureShift): ClosedShift {
    const { closedAt, countedCash, explanation, cash, backlog } = structuredClone(shift.closing!);
    return {
      id: shift.id, code: shiftCode(shift.id), employeeName: shift.employeeName, openedAt: shift.openedAt, closedAt, cash, countedCash,
      difference: countedCash - cash.expected, explanation, backlog,
    };
  }

  function assertNoneOpen() {
    const current = currentShiftDto(shifts);
    if (current) throw new ShiftError(409, 'SHIFT_ALREADY_OPEN', { current });
  }

  return {
    /** GET /cashier-shifts/opening-preview (S3, S7). */
    getOpeningPreview(): OpeningPreview {
      assertNoneOpen();
      return openingPreview();
    },

    /** POST /cashier-shifts: opens the shift and accepts the handover in one step (S1–S4). */
    openShift({ previousShiftId, topUp, requestId }: OpenShiftInput): CurrentShift {
      return replay('open', previousShiftId ?? 0, requestId, () => {
        if (!isMoney(topUp)) throw new ShiftError(400, 'VALIDATION_ERROR');
        assertNoneOpen();
        const previous = shifts.latestClosed;
        if (previousShiftId !== (previous?.id ?? null)) throw new ShiftError(409, 'SHIFT_HANDOVER_CHANGED', { openingPreview: openingPreview() });
        if (!isMoney((previous?.closing?.countedCash ?? 0) + topUp)) throw new ShiftError(400, 'VALIDATION_ERROR');
        // Writes start here.
        shifts.open({ topUp });
        return { shift: currentShiftDto(shifts) };
      });
    },

    /** GET /cashier-shifts/current/closing-preview (S5–S7). */
    getClosingPreview(): ClosingPreview {
      if (!shifts.current) throw new ShiftError(409, 'SHIFT_NOT_OPEN');
      return closingPreview(shifts.current);
    },

    /** POST /cashier-shifts/:id/closure (S8–S11). */
    closeShift(shiftId: number, { countedCash, explanation, expectedCash, backlogKeys, requestId }: CloseShiftInput): ClosedShift {
      return replay('close', shiftId, requestId, () => {
        const shift = shifts.current;
        if (shift?.id !== shiftId) throw new ShiftError(409, 'SHIFT_ALREADY_CLOSED');
        const reason = explanation?.trim() || null;
        if (!isMoney(countedCash) || (reason !== null && reason.length > maxExplanationLength)) throw new ShiftError(400, 'VALIDATION_ERROR');
        const now = closingPreview(shift);
        if (expectedCash !== now.cash.expected) throw new ShiftError(409, 'SHIFT_TOTALS_CHANGED', { closingPreview: now });
        const confirmed = new Set(backlogKeys);
        if (now.backlog.some((entry) => !confirmed.has(entry.key))) throw new ShiftError(409, 'BACKLOG_NOT_CONFIRMED', { closingPreview: now });
        if (countedCash !== now.cash.expected && reason === null) throw new ShiftError(400, 'EXPLANATION_REQUIRED');
        if (consumeFailFlag()) throw new ShiftError(500, 'SHIFT_CLOSE_FAILED');
        // Writes start here.
        return closedDto(shifts.close({ countedCash, explanation: reason, cash: now.cash, backlog: now.backlog }));
      });
    },

    /** GET /cashier-shifts/latest-closed (BH12). */
    getLatestClosedShift(): LatestClosedShift {
      return { shift: shifts.latestClosed && closedDto(shifts.latestClosed) };
    },
  };
}

export type ShiftStore = ReturnType<typeof createShiftStore>;
