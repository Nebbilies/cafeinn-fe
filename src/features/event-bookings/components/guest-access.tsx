'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/shared/api/api-error';
import { GuestAccessChangedAfterRequest, guestBookingKey } from '../api/booking-queries';
import type { Access } from '../schemas/booking.schema';

type Grant = Access & { scope: string; email: string };
type GuestAccess = {
  grant: Grant | null;
  expired: boolean;
  replace: (access: (Access & { email: string }) | null) => void;
  run: <T>(grant: Grant, request: () => Promise<T>) => Promise<T>;
};
const Context = createContext<GuestAccess | null>(null);
export function GuestBookingProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [grant, setGrant] = useState<Grant | null>(null);
  const [expired, setExpired] = useState(false);
  const current = useRef<Grant | null>(null);
  const replace = useCallback((access: (Access & { email: string }) | null) => {
    const next = access && { ...access, scope: crypto.randomUUID() };
    current.current = next;
    setExpired(false);
    client.removeQueries({ queryKey: guestBookingKey });
    setGrant(next);
  }, [client]);
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => {
      if (current.current === grant) { replace(null); setExpired(true); }
    }, Math.max(0, Date.parse(grant.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [grant, replace]);
  useEffect(() => () => {
    current.current = null;
    client.removeQueries({ queryKey: guestBookingKey });
  }, [client]);
  async function run<T>(expected: Grant, request: () => Promise<T>) {
    const hasAccess = () => current.current === expected && Date.parse(expected.expiresAt) > Date.now();
    try {
      if (!hasAccess()) throw new ApiError(401, 'BOOKING_ACCESS_REQUIRED');
      const result = await request();
      if (!hasAccess()) throw new GuestAccessChangedAfterRequest();
      return result;
    } catch (error) {
      if (current.current === expected && error instanceof ApiError && error.status === 401) {
        replace(null);
        setExpired(true);
      }
      throw error;
    }
  }
  return <Context.Provider value={{ grant, expired, replace, run }}>{children}</Context.Provider>;
}
export function useGuestAccess() {
  const access = useContext(Context);
  if (!access) throw new Error('Guest booking provider required');
  return access;
}
