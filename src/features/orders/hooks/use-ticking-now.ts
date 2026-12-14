"use client";

import { useEffect, useState } from "react";
import { PREPARATION_CLOCK_TICK_MS } from "../constants/preparation.constants";

/**
 * The current time in ms, updated every `intervalMs`. Only leaf labels use it (R17), so the
 * queue list does not re-render every second.
 */
export function useTickingNow(intervalMs = PREPARATION_CLOCK_TICK_MS) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
