'use client';

import { useCallback, useRef } from 'react';

/**
 * Runs an action unless the previous one is still running. The guard is a ref, so a second click in the
 * same tick is ignored before React renders the pending state.
 */
export function useSingleFlight() {
  const running = useRef(false);
  return useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    try {
      return await action();
    } finally {
      running.current = false;
    }
  }, []);
}
