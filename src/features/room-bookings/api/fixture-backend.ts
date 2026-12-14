import {
  createOrderStore, createPosFixtureState, createPreparationStore, readFixtureShiftOpen, seedPosOrders,
} from '../../orders/fixture.ts';
import {
  createBankSimulator, createPaymentFixtureState, createPaymentStore, createReceiptStore, readFixturePaymentFlag, seedPayments,
} from '../../payments/fixture.ts';
import { createFixtureSeed, fixtureRooms } from '../fixtures/room-bookings.fixture.ts';
import { createRoomBookingStore } from './room-booking-store.ts';
import { createFixtureState } from './room-fixture-state.ts';
import { createRoomRentalStore } from './room-rental-store.ts';

// Temporary backend used by the *.api.ts files until the booking and order endpoints exist. One
// state per browser tab, shared by the guest and staff pages and by every fixture store (rooms,
// rentals, orders, payments); it resets on reload.

/** D20 demo flag; outside a browser (tests, server rendering) the shift is open. */
const sessionStorageOf = () => (typeof window === 'undefined' ? undefined : window.sessionStorage);

function createFixtureBackend(now: () => Date = () => new Date()) {
  const state = createFixtureState({ now, rooms: fixtureRooms(), seed: createFixtureSeed(now()) });
  const pos = createPosFixtureState(state, { shiftOpen: readFixtureShiftOpen(sessionStorageOf) });
  seedPosOrders(pos);
  // BL-060 4a demo flag, read and cleared on each cash confirmation.
  const payments = createPaymentFixtureState(pos, { consumeFailFlag: () => readFixturePaymentFlag(sessionStorageOf) });
  seedPayments(payments);
  const paymentStore = createPaymentStore(payments);
  return {
    ...createRoomBookingStore(state), ...createRoomRentalStore(state), ...createOrderStore(pos), ...createPreparationStore(pos),
    ...paymentStore, ...createReceiptStore(payments, paymentStore), ...createBankSimulator(payments),
  };
}

export type FixtureBackend = ReturnType<typeof createFixtureBackend>;

let backend: FixtureBackend | undefined;

/** Starts a fresh fixture backend, optionally on a fixed clock (tests and demos). */
export function resetFixtureBackend(now?: () => Date) {
  backend = createFixtureBackend(now);
}

function fixtureBackend() {
  backend ??= createFixtureBackend();
  return backend;
}

const latencyMs = 250;

function abortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** Runs a fixture operation after a short, cancellable delay, like a network request. */
export function simulateRequest<T>(operation: (backend: FixtureBackend) => T, signal?: AbortSignal, delay = latencyMs): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      try {
        resolve(operation(fixtureBackend()));
      } catch (error) {
        reject(error);
      }
    }, delay);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
