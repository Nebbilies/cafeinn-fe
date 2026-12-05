import { createFixtureSeed, fixtureRooms } from '../fixtures/room-bookings.fixture.ts';
import { createRoomBookingStore, type RoomBookingStore } from './room-booking-store.ts';

// Temporary backend used by the *.api.ts files until the booking endpoints exist. One store per
// browser tab, shared by the guest and staff pages; it resets on reload.

let store: RoomBookingStore | undefined;

function fixtureStore() {
  const now = () => new Date();
  store ??= createRoomBookingStore({ now, rooms: fixtureRooms(), seed: createFixtureSeed(now()) });
  return store;
}

const latencyMs = 250;

function abortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** Runs a fixture operation after a short, cancellable delay, like a network request. */
export function simulateRequest<T>(operation: (backend: RoomBookingStore) => T, signal?: AbortSignal, delay = latencyMs): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      try {
        resolve(operation(fixtureStore()));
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
