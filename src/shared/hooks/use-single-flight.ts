'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Runs an action unless the previous one is still running. The guard is a ref, so a second click in the
 * same tick is ignored before React renders the pending state.
 */
export function useSingleFlight(onBusyChange?: (busy: boolean) => void) {
  const running = useRef(false);
  return useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    onBusyChange?.(true);
    try {
      return await action();
    } finally {
      running.current = false;
      onBusyChange?.(false);
    }
  }, [onBusyChange]);
}

/** Busy state follows the action even if its mutation observer resets while the action runs. */
export function useSingleFlightState() {
  const [busy, setBusy] = useState(false);
  const run = useSingleFlight(setBusy);
  return { run, busy };
}
