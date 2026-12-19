// Public fixture surface for the orders and payments fixtures (BL-058–061), which share this feature's
// in-memory rentals and orders until the backend exists (docs/pos-and-preparation.md, "Shared
// fixture state"). It holds state types and helpers only, never the fixture backend itself.
export type { FixtureOrder, FixtureRental } from './fixtures/room-bookings.fixture.ts';
export {
  bookingCode, orderCode, rentalStatus, statusPaymentState, type FixtureAccount, type FixturePaymentLock, type FixturePaymentResolvers,
  type FixturePaymentState, type FixtureState,
} from './api/room-fixture-state.ts';
export { vietnamDate, toInstant, intervalsOverlap } from './room-schedule.ts';
