import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { readStaffLoginMarker } from '../auth/api/auth.api.ts';
import { isCurrentSession } from '../auth/api/session-scope.ts';

export type ShiftActor = {
  id: number;
  sessionGeneration: string;
  sessionId?: string;
  loginMarker?: string;
};

export class ShiftDispatchBlocked extends Error {
  readonly reason: 'offline' | 'session';

  constructor(reason: 'offline' | 'session') {
    super(reason);
    this.reason = reason;
  }
}

export function shiftWriteOptions<Input, Output>(
  client: QueryClient,
  actor: ShiftActor,
  dispatch: (input: Input) => Promise<Output>,
) {
  return {
    // Run the guard immediately, even offline. A write must never enter the reconnect queue.
    networkMode: 'always' as const,
    retry: false as const,
    mutationFn: (input: Input) => {
      if (!isCurrentSession(client, actor.id, actor.sessionGeneration, 'sales.manage') ||
        (actor.loginMarker && actor.loginMarker !== readStaffLoginMarker())) {
        throw new ShiftDispatchBlocked('session');
      }
      if (!onlineManager.isOnline() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        throw new ShiftDispatchBlocked('offline');
      }
      return dispatch(input);
    },
  };
}
