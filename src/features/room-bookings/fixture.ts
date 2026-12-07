// Public fixture surface for the orders fixture (BL-058, BL-059), which shares this feature's
// in-memory rentals and orders until the backend exists (docs/pos-and-preparation.md, "Shared
// fixture state"). It holds state types and helpers only, never the fixture backend itself.
export type { FixtureOrder, FixtureRental } from './fixtures/room-bookings.fixture.ts';
export { bookingCode, orderCode, rentalStatus, type FixtureState } from './api/room-fixture-state.ts';
export { vietnamDate, toInstant } from './room-schedule.ts';
