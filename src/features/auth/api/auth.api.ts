import { z } from 'zod';
import { queryOptions } from '@tanstack/react-query';
import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { ApiError } from '../../../shared/api/api-error.ts';

export async function staffRequest(path: string, method = 'GET', body?: unknown, signal?: AbortSignal) {
  return requestStaffJson(publicEnvironment.apiBaseUrl + path, method, body, signal);
}
const identity = z.object({
  id: z.number().int(),
  sessionId: z.uuid().optional(),
  fullName: z.string(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
});

// Local to a QueryClient's authenticated lifecycle, not an account ID or auth token.
// Refetches of the same server session preserve the generation; every successful signIn
// creates a new one, even for that account. Logout/401 or cache removal ends it.
type StaffSession = z.infer<typeof identity> & { sessionGeneration: string; loginMarker?: string };
export async function readStaffIdentity(signal: AbortSignal) {
  return identity.parse(await staffRequest('/auth/session', 'GET', undefined, signal));
}
const sessionKey = ['private', 'session'] as const;
const loginKey = 'cafeinn.staff.login';
const markerFormat = z.uuidv4();
const blockedCookie = 'cafeinn-staff-marker-unavailable';
let markerBlockedLocally = false;

function markerBlockedAcrossTabs() {
  return typeof document !== 'undefined' && document.cookie.split('; ').includes(blockedCookie + '=1');
}

// Observes logins from other CafeInn tabs without storing identity or credentials.
export function readStaffLoginMarker() {
  try {
    if (markerBlockedLocally || markerBlockedAcrossTabs()) return undefined;
    return markerFormat.safeParse(window.localStorage.getItem(loginKey)).data;
  } catch { return undefined; }
}

function revokeStaffLoginMarker() {
  // Quota failures can still allow the previous login to be removed.
  try {
    const storage = window.localStorage;
    storage.removeItem(loginKey);
    if (storage.getItem(loginKey) === null) return true;
  } catch { /* Read-only storage needs a separate revocation signal. */ }
  try {
    document.cookie = blockedCookie + '=1; Path=/; SameSite=Strict; Max-Age=31536000';
    return markerBlockedAcrossTabs();
  } catch { return false; }
}

function publishStaffLoginMarker(generation: string) {
  try {
    const storage = window.localStorage;
    storage.setItem(loginKey, generation);
    if (storage.getItem(loginKey) === generation) {
      markerBlockedLocally = false;
      if (markerBlockedAcrossTabs()) document.cookie = blockedCookie + '=; Path=/; SameSite=Strict; Max-Age=0';
      return readStaffLoginMarker() === generation ? generation : undefined;
    }
  } catch { /* The session cookie may already have changed. */ }
  markerBlockedLocally = !revokeStaffLoginMarker();
  return undefined;
}

export const sessionQuery = queryOptions({
  queryKey: sessionKey,
  retry: false,
  queryFn: async ({ signal, client }): Promise<StaffSession | null> => {
    const previous = client.getQueryData<StaffSession | null>(sessionKey);
    const loginMarker = readStaffLoginMarker();
    try {
      const staff = await readStaffIdentity(signal);
      return {
        ...staff,
        loginMarker,
        sessionGeneration: previous?.id === staff.id && previous.sessionId === staff.sessionId
          ? previous.sessionGeneration : crypto.randomUUID(),
      };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
});
export async function signIn(identifier: string, password: string) {
  const staff = identity.parse(await staffRequest('/auth/login', 'POST', { identifier, password }));
  const sessionGeneration = crypto.randomUUID();
  return { ...staff, sessionGeneration, loginMarker: publishStaffLoginMarker(sessionGeneration) };
}
export function errorKey(error: unknown) {
  return error instanceof ApiError ? 'auth.errors.' + error.code : 'auth.errors.generic';
}
