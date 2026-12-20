import { useEffect, useState } from 'react';

export function useDeadline(at: number) {
  const [observed, setObserved] = useState(() => Date.now());
  useEffect(() => {
    if (!Number.isFinite(at) || at <= observed) return;
    const timer = setTimeout(() => setObserved(Date.now()), Math.min(2_147_483_647, Math.max(0, at - Date.now())));
    return () => clearTimeout(timer);
  }, [at, observed]);
  return at <= observed;
}
