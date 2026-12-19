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
  fullName: z.string(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
});

// Local to a QueryClient's authenticated lifecycle, not an account ID or auth token.
// Refetches of the same account preserve the generation; every successful signIn
// creates a new one, even for that account. Logout/401 or cache removal ends it.
type StaffSession = z.infer<typeof identity> & { sessionGeneration: string; loginMarker?: string };
const sessionKey = ['private', 'session'] as const;
const loginKey = 'cafeinn.staff.login';

// Observes logins from other CafeInn tabs without storing identity or credentials.
export function readStaffLoginMarker() {
  try { return window.localStorage.getItem(loginKey) ?? undefined; } catch { return undefined; }
}

export const sessionQuery = queryOptions({
  queryKey: sessionKey,
  retry: false,
  queryFn: async ({ signal, client }): Promise<StaffSession | null> => {
    const previous = client.getQueryData<StaffSession | null>(sessionKey);
    const loginMarker = readStaffLoginMarker();
    try {
      const staff = identity.parse(await staffRequest('/auth/session', 'GET', undefined, signal));
      return {
        ...staff,
        loginMarker,
        sessionGeneration: previous?.id === staff.id && previous.loginMarker === loginMarker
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
  try { window.localStorage.setItem(loginKey, sessionGeneration); } catch { /* In-tab generation still changes. */ }
  return { ...staff, sessionGeneration, loginMarker: readStaffLoginMarker() };
}
export function errorKey(error: unknown) {
  return error instanceof ApiError ? 'auth.errors.' + error.code : 'auth.errors.generic';
}
