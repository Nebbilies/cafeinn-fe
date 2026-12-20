// Public fixture surface: the room-bookings fixture backend composes the payment stores with the
// room and order stores so that every feature shares one in-memory state per tab
// (docs/payment-and-receipts.md, "Shared fixture state"). It goes away when the payment API
// functions call the backend.
export {
  createPaymentFixtureState, type FixtureAllocation, type FixturePayment, type FixtureRefundResolvers, type PaymentFixtureState,
} from './api/payment-fixture-state.ts';
export { createPaymentStore } from './api/payment-store.ts';
export { createBankSimulator } from './api/bank-simulator.ts';
export { createReceiptStore } from './api/receipt-store.ts';
export { readFixturePaymentFlag, seedPayments } from './fixtures/payment.fixture.ts';
