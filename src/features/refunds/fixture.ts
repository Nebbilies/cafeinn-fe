// Public fixture surface: the room-bookings fixture backend composes the refund store with the order,
// payment and shift stores so that every feature shares one in-memory state per tab
// (docs/refunds-and-shifts.md, "Shared fixture state"). It goes away when the refund API functions
// call the backend.
export { createRefundFixtureState, type RefundFixtureState } from './api/refund-fixture-state.ts';
export { createRefundStore } from './api/refund-store.ts';
export { seedRefunds } from './fixtures/refund.fixture.ts';
