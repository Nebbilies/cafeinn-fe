// Public fixture surface: the order and payment fixtures read the one shift state, and the
// room-bookings fixture backend composes it with the other stores (docs/refunds-and-shifts.md,
// "Shared fixture state"). It goes away when the shift API functions call the backend.
export { createShiftFixtureState, currentShiftDto, shiftCode, type FixtureShift, type ShiftFixtureState } from './api/shift-fixture-state.ts';
export { closeShiftAsExpected, createShiftStore } from './api/shift-store.ts';
export { shiftCashOf } from './api/shift-cash.ts';
export { fixtureShiftStorageKey, readFixtureCloseFailure, readFixtureShiftMode, seedShifts } from './fixtures/shift.fixture.ts';
