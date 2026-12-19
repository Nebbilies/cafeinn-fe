import { ApiError } from '../../../shared/api/api-error.ts';

const changed = 'cafeinn-booking-attempt';

export function creationKey(programId: number, staffId?: number) {
  return `cafeinn.booking.create.${staffId ?? 'guest'}.${programId}`;
}

export function readAttempt(key: string) {
  try { return window.sessionStorage.getItem(key); } catch { return null; }
}

export function subscribeAttempts(notify: () => void) {
  window.addEventListener(changed, notify);
  window.addEventListener('storage', notify);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener('storage', notify);
  };
}

// Persist before dispatch. Store only the attempt reference, never contact details or an OTP.
export function beginAttempt(key: string, reference: string, previous: string | null = null) {
  if (readAttempt(key) !== previous) throw new ApiError(409, 'BOOKING_ATTEMPT_PENDING');
  try { window.sessionStorage.setItem(key, reference); }
  catch { throw new ApiError(400, 'BOOKING_STORAGE_UNAVAILABLE'); }
  window.dispatchEvent(new Event(changed));
}

export function finishAttempt(key: string, reference: string, previous: string | null = null) {
  if (readAttempt(key) !== reference) return;
  if (previous === null) window.sessionStorage.removeItem(key);
  else window.sessionStorage.setItem(key, previous);
  window.dispatchEvent(new Event(changed));
}
