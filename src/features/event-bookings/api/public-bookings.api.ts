import { requestJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import * as dto from '../schemas/booking.schema.ts';

const base = publicEnvironment.apiBaseUrl + '/public';
const management = '/event-bookings/';
function post(path: string, body: unknown, token?: string, signal?: AbortSignal) {
  return requestJson(base + path, { method: 'POST', credentials: 'omit', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  });
}
export async function getTerms(programId: number, signal?: AbortSignal) {
  return dto.terms.parse(await requestJson(base + '/programs/' + programId + '/booking-terms', { credentials: 'omit', cache: 'no-store', signal }));
}
export async function requestCode(input: { action: 'MANAGE'; email: string } | { action: 'CREATE'; programId: number; booking: dto.OnlineIntent }) {
  return dto.challenge.parse(await post(management + 'verification/request', input));
}
export async function confirmAccess(email: string, challenge: string, code: string) {
  return dto.access.parse(await post(management + 'verification/confirm', { email, challenge, code }));
}
export async function createOnline(programId: number, intent: dto.OnlineIntent, challenge: string, code: string) {
  return dto.guestReceipt.parse(await post('/programs/' + programId + '/bookings', { ...intent, challenge, code }));
}
export function guestBookingActions(token: string) {
  return {
    list: async (page: number, pageSize: number, signal: AbortSignal) =>
      dto.guestPage.parse(await post(management + 'lookup', { page, pageSize }, token, signal)),
    cancel: async (bookingCode: string) => dto.booking.parse(await post(management + 'cancel', { bookingCode }, token)),
    resend: async (bookingCode: string) => dto.delivery.parse(await post(management + 'resend', { bookingCode }, token)),
  };
}
