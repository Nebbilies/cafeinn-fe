import { getQueryClient } from '../../../shared/providers/query-client.ts';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { createOrderStore, createPosFixtureState, createPreparationStore, seedPosOrders } from '../../orders/fixture.ts';
import {
  createBankSimulator, createPaymentFixtureState, createPaymentStore, createReceiptStore, readFixturePaymentFlag, seedPayments,
} from '../../payments/fixture.ts';
import { createRefundFixtureState, createRefundStore, seedRefunds } from '../../refunds/fixture.ts';
import {
  closeShiftAsExpected, createShiftFixtureState, createShiftStore, readFixtureCloseFailure, readFixtureShiftMode, seedShifts,
} from '../../shifts/fixture.ts';
import { createStudyRoomStore } from '../../study-rooms/fixture.ts';
import { createFixtureSeed, fixtureRooms } from '../fixtures/room-bookings.fixture.ts';
import { createRoomBookingStore } from './room-booking-store.ts';
import { createFixtureState, demoAccount, type FixtureAccount } from './room-fixture-state.ts';
import { createRoomRentalStore } from './room-rental-store.ts';

// Temporary backend used by the *.api.ts files until the booking and order endpoints exist. One
// state per browser tab, shared by the guest and staff pages and by every fixture store (rooms,
// rentals, orders, payments); it resets on reload.

/** Demo flags; outside a browser (tests, server rendering) there is none, so a shift is open. */
const sessionStorageOf = () => (typeof window === 'undefined' ? undefined : window.sessionStorage);

/**
 * The actor of a write, as the backend would take it from the session cookie: the portal keeps the
 * answer of `GET /auth/session` in the query cache, so no API function needs an actor parameter.
 */
function sessionAccount(): FixtureAccount {
  const session = getQueryClient().getQueryData(sessionQuery.queryKey);
  return session ? { id: session.id, name: session.fullName } : demoAccount;
}

/** The account that sent the request being processed; a request carries the cookie it was sent with. */
let requestAccount: FixtureAccount | null = null;
const actor = () => requestAccount ?? sessionAccount();

/** A counter that never had a shift has no order and no rental that was checked out on one. */
function withoutOrders({ bookings, rentals }: ReturnType<typeof createFixtureSeed>): ReturnType<typeof createFixtureSeed> {
  return { bookings, rentals: rentals.filter((rental) => rental.orderId === null), orders: [] };
}

function createFixtureBackend(now: () => Date = () => new Date(), account: () => FixtureAccount = actor) {
  const shiftMode = readFixtureShiftMode(sessionStorageOf);
  const seed = createFixtureSeed(now());
  const state = createFixtureState({ now, account, rooms: fixtureRooms(), seed: shiftMode === 'none' ? withoutOrders(seed) : seed });
  const shifts = createShiftFixtureState(state);
  if (shiftMode !== 'none') seedShifts(shifts, state.time());
  const pos = createPosFixtureState(state, { shift: shifts });
  if (shiftMode !== 'none') seedPosOrders(pos);
  // BL-060 4a demo flag, read and cleared on each cash confirmation.
  const payments = createPaymentFixtureState(pos, { consumeFailFlag: () => readFixturePaymentFlag(sessionStorageOf) });
  if (shiftMode !== 'none') seedPayments(payments);
  const refunds = createRefundFixtureState(payments);
  if (shiftMode !== 'none') seedRefunds(refunds);
  if (shiftMode === 'closed') closeShiftAsExpected(payments);
  const paymentStore = createPaymentStore(payments);
  return {
    ...createRoomBookingStore(state), ...createRoomRentalStore(state), ...createStudyRoomStore(state), ...createOrderStore(pos), ...createPreparationStore(pos),
    ...paymentStore, ...createReceiptStore(payments, paymentStore), ...createBankSimulator(payments),
    ...createShiftStore(payments, { consumeFailFlag: () => readFixtureCloseFailure(sessionStorageOf) }),
    ...createRefundStore(refunds),
  };
}

export type FixtureBackend = ReturnType<typeof createFixtureBackend>;

let backend: FixtureBackend | undefined;

/** Starts a fresh fixture backend, optionally on a fixed clock and with a fixed account (tests and demos). */
export function resetFixtureBackend(now?: () => Date, account?: () => FixtureAccount) {
  backend = createFixtureBackend(now, account);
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
    // Read now: the user may sign out, or another one sign in, before the delay ends.
    const sender = sessionAccount();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      requestAccount = sender;
      try {
        resolve(operation(fixtureBackend()));
      } catch (error) {
        reject(error);
      } finally {
        requestAccount = null;
      }
    }, delay);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
