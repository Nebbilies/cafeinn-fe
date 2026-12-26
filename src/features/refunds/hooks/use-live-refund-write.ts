import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { sessionQuery, readStaffIdentity } from '../../auth/api/auth.api';
import { isCurrentSession } from '../../auth/api/session-scope';
import { orderKeys, preparationKeys } from '../../orders';
import { roomRentalKeys } from '../../room-bookings';
import { shiftKeys } from '../../shifts';
import { runScopedRefundWrite } from '../refund-write-session';
import { livePaymentKeys } from '../../payments/api/payments-live.queries';

export const liveRefundKey = (generation: string) => ['refunds-live', generation] as const;

export function useLiveRefundWrite() {
  const client = useQueryClient();
  const actor = useQuery(sessionQuery).data;
  const guard = useRef(false);
  const [busy, setBusy] = useState(false);
  const current = (permission: string) => Boolean(actor && isCurrentSession(client, actor.id, actor.sessionGeneration, permission));

  async function run<T>(permission: string, operation: (stillAllowed: () => boolean) => Promise<T>) {
    if (!actor || !current(permission) || guard.current) return;
    guard.current = true;
    setBusy(true);
    try {
      const identity = await readStaffIdentity(new AbortController().signal);
      if (!current(permission) || identity.id !== actor.id || identity.sessionId !== actor.sessionId
        || !identity.permissions.includes(permission)) return;
      const generation = actor.sessionGeneration;
      const result = await runScopedRefundWrite(() => current(permission), operation, () =>
        Promise.allSettled([
          liveRefundKey(generation), ['charge-adjustments-live', generation], livePaymentKeys.session(generation),
          orderKeys.all, preparationKeys.all, roomRentalKeys.all, shiftKeys.live(generation),
        ].map((queryKey) => client.invalidateQueries({ queryKey }))));
      return current(permission) ? result : undefined;
    } catch (error) {
      if (current(permission)) throw error;
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return { actor, busy, run, current };
}
