// Public fixture surface: the room-bookings fixture backend composes the order store with its own
// stores so that both features share one in-memory state per tab (docs/pos-and-preparation.md,
// "Shared fixture state"). It goes away when the order API functions call the backend.
export { createPosFixtureState, type PosFixtureState } from './api/pos-fixture-state.ts';
export { createOrderStore } from './api/order-store.ts';
export { createPreparationStore } from './api/preparation-store.ts';
export { readFixtureShiftOpen, seedPosOrders } from './fixtures/pos.fixture.ts';
