import assert from 'node:assert/strict';

// Shared setup for the payment store tests: a room state, the POS state, the payment state and
// its stores on a controllable clock, with no seed unless a test adds one.

const { createFixtureState } = await import('../../src/features/room-bookings/api/room-fixture-state.ts');
const { createRoomRentalStore } = await import('../../src/features/room-bookings/api/room-rental-store.ts');
const { fixtureRooms } = await import('../../src/features/room-bookings/fixtures/room-bookings.fixture.ts');
const { parseTime, toInstant } = await import('../../src/features/room-bookings/room-schedule.ts');
const { createPosFixtureState } = await import('../../src/features/orders/api/pos-fixture-state.ts');
const { createOrderStore } = await import('../../src/features/orders/api/order-store.ts');
const { createPreparationStore } = await import('../../src/features/orders/api/preparation-store.ts');
const { createPaymentFixtureState } = await import('../../src/features/payments/api/payment-fixture-state.ts');
const { createPaymentStore } = await import('../../src/features/payments/api/payment-store.ts');
const { createBankSimulator } = await import('../../src/features/payments/api/bank-simulator.ts');
const { createReceiptStore } = await import('../../src/features/payments/api/receipt-store.ts');
const { createShiftStore } = await import('../../src/features/shifts/api/shift-store.ts');
const { ApiError } = await import('../../src/shared/api/api-error.ts');

type Seed = Parameters<typeof createFixtureState>[0]['seed'];
type FixtureRental = Seed['rentals'][number];

export const today = '2026-12-10';
export const at = (time: string) => toInstant(today, parseTime(time));
const snapshot = { hourlyRate: 80_000, minimumDurationMinutes: 60, roundingBlockMinutes: 15 };

export const rentalSeed = (overrides: Partial<FixtureRental> = {}): FixtureRental => ({
  id: 1, roomId: 1, bookingId: null, contactName: 'Trần Quốc Bảo', phone: '091 555 6666', guestCount: 2,
  checkedInAt: at('08:00'), expectedCheckoutAt: at('12:00'), checkedOutAt: null, snapshot, endReason: null, billing: null,
  movedFromRentalId: null, movedToRentalId: null, orderId: null, readyConfirmedAt: null, ...overrides,
});

export function setupPayments(time = '10:00', { seed = {}, shiftOpen = true, failFlag = false, account }: { seed?: Partial<Seed>; shiftOpen?: boolean; failFlag?: boolean; account?: () => { id: number; name: string } } = {}) {
  const clock = { value: new Date(at(time)) };
  const room = createFixtureState({ now: () => clock.value, rooms: fixtureRooms(), seed: { bookings: [], rentals: [], orders: [], ...seed }, account });
  const pos = createPosFixtureState(room, { shiftOpen });
  const flag = { value: failFlag };
  const state = createPaymentFixtureState(pos, { consumeFailFlag: () => { const value = flag.value; flag.value = false; return value; } });
  const orders = createOrderStore(pos);
  const rentals = createRoomRentalStore(room);
  const preparation = createPreparationStore(pos);
  const payments = createPaymentStore(state);
  const bank = createBankSimulator(state);
  const receipts = createReceiptStore(state, payments);
  const closeFails = { value: false };
  const shifts = createShiftStore(state, { consumeFailFlag: () => { const value = closeFails.value; closeFails.value = false; return value; } });
  const set = (value: string) => { clock.value = new Date(at(value)); };
  const itemId = (name: string) => pos.menuItems.find((item) => item.name === name)!.id;
  const line = (name: string, quantity = 1, notes: string | null = null) => ({ menuItemId: itemId(name), quantity, notes });
  let request = 0;
  const id = () => `request-${++request}`;
  /** A table order with lines (70 000 + 45 000) and, optionally, a 60 000 surcharge. */
  const tableOrder = (tableId = 1, surcharge = false) => {
    const { order } = orders.placeOrder({ context: { serviceType: 'DINE_IN', tableId }, lines: [line('Cà phê sữa', 2, 'Ít đá'), line('Trà đào')], requestId: id() });
    if (surcharge) pos.surcharges.push({ id: pos.takeSurchargeId(), orderId: order.id, label: 'Acoustic', unitPrice: 30_000, quantity: 2 });
    return orders.getOrder(order.id);
  };
  const due = (orderId: number) => payments.getPaymentSummary(orderId).amounts.due;
  /** Closes the open shift, if any, and opens the next one, which must get the id the test expects. */
  const openShift = (shiftId: number) => {
    if (pos.shift.current) pos.shift.close({ countedCash: 0, explanation: null });
    assert.equal(pos.shift.open({ topUp: 0 }).id, shiftId);
  };
  return { clock, room, pos, state, orders, rentals, preparation, payments, bank, receipts, shifts, set, itemId, line, id, tableOrder, due, flag, closeFails, openShift };
}

export type PaymentEnv = ReturnType<typeof setupPayments>;

/** Everything a rejected request must leave as it was. */
export const dump = (env: PaymentEnv) => JSON.stringify([
  env.room.orders, env.room.rentals, env.pos.lines, env.state.payments, env.state.allocations, env.state.receipts, env.pos.shift.shifts,
]);

export function rejects(action: () => unknown, code: string, details: Record<string, unknown> = {}) {
  assert.throws(action, (error: unknown) => {
    if (!(error instanceof ApiError) || error.code !== code) return false;
    for (const [key, value] of Object.entries(details)) assert.deepEqual((error as unknown as Record<string, unknown>)[key], value);
    return true;
  });
}
