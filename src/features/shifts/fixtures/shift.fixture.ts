import type { ShiftFixtureState } from '../api/shift-fixture-state.ts';

/** Session storage key of the shift demo flag (BL-058 D20). */
export const fixtureShiftStorageKey = 'cafeinn.fixture.shift';

/** `open`: shift 2 is open; `closed`: shift 2 was closed; `none`: the counter never had a shift. */
export type FixtureShiftMode = 'open' | 'closed' | 'none';

/** Reads the demo flag; any other value or a storage failure means the shift is open. */
export function readFixtureShiftMode(getStorage: () => Pick<Storage, 'getItem'> | undefined): FixtureShiftMode {
  try {
    const value = getStorage()?.getItem(fixtureShiftStorageKey);
    return value === 'closed' || value === 'none' ? value : 'open';
  } catch {
    return 'open';
  }
}

const failClose = 'fail-close';

/** Reads and clears the one-shot S11 demo flag: the next close fails and the shift stays open. */
export function readFixtureCloseFailure(getStorage: () => Pick<Storage, 'getItem' | 'removeItem'> | undefined): boolean {
  try {
    const storage = getStorage();
    if (storage?.getItem(fixtureShiftStorageKey) !== failClose) return false;
    storage.removeItem(fixtureShiftStorageKey);
    return true;
  } catch {
    return false;
  }
}

const hourMs = 3_600_000;

/**
 * Yesterday's closed shift and the open one, which receives every seeded order and collection.
 * Shift 1 had no movements, so it counted exactly its top-up.
 */
export function seedShifts(state: ShiftFixtureState, now: number) {
  const ago = (hours: number) => new Date(now - hours * hourMs).toISOString();
  state.open({ topUp: 500_000, at: ago(27), by: { id: 2, name: 'Phạm Gia Minh' } });
  state.close({ countedCash: 500_000, explanation: null, at: ago(13) });
  state.open({ topUp: 0, at: ago(3), by: { id: 1, name: 'Lê Thu Trang' } });
}
