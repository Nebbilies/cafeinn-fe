'use client';

import { useEffect, useState } from 'react';

/**
 * The current time in ms, updated every `intervalMs`. Only leaf labels use it (R17), so the
 * queue list does not re-render every second.
 */
export function useTickingNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
