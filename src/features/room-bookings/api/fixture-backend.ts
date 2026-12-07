import { createFixtureSeed, fixtureRooms } from '../fixtures/room-bookings.fixture.ts';
import { createRoomBookingStore } from './room-booking-store.ts';
import { createFixtureState } from './room-fixture-state.ts';
import { createRoomRentalStore } from './room-rental-store.ts';

// Temporary backend used by the *.api.ts files until the booking endpoints exist. One state per
// browser tab, shared by the guest and staff pages and by every fixture store; it resets on reload.

function createFixtureBackend(now: () => Date = () => new Date()) {
  const state = createFixtureState({ now, rooms: fixtureRooms(), seed: createFixtureSeed(now()) });
  return { ...createRoomBookingStore(state), ...createRoomRentalStore(state) };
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
