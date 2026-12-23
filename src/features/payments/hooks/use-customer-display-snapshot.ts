'use client';

import { useEffect, useState } from 'react';
import { customerDisplaySource, idleSnapshot, parseDisplayMessage } from '../customer-display';
import type { CustomerDisplayMessage, CustomerDisplaySnapshot } from '../schemas/customer-display.schema';

/**
 * Display side of D7: idle in the server render and the first browser render (so hydration
 * matches); ask the opening BH05 for its snapshot, including after a reload of BH05.
 */
export function useCustomerDisplaySnapshot() {
  const [snapshot, setSnapshot] = useState<CustomerDisplaySnapshot>(idleSnapshot);
  useEffect(() => {
    const opener: Window | null = window.opener;
    if (!opener) return;
    const origin = window.location.origin;
    let lastSnapshotAt = 0;
    const receive = (event: MessageEvent) => {
      if (event.source !== opener || event.origin !== origin || !customerDisplaySource(window.location.hash)) return;
      const message = parseDisplayMessage(event.data);
      if (message?.type === 'snapshot') {
        lastSnapshotAt = Date.now();
        setSnapshot(message.snapshot);
      }
    };
    const request = () => {
      if (opener.closed || !customerDisplaySource(window.location.hash)) {
        setSnapshot(idleSnapshot);
        return;
      }
      if (lastSnapshotAt && Date.now() - lastSnapshotAt > 6_000) {
        lastSnapshotAt = 0;
        setSnapshot(idleSnapshot);
      }
      opener.postMessage({ type: 'request' } satisfies CustomerDisplayMessage, origin);
    };
    const changeSource = () => {
      setSnapshot(idleSnapshot);
      request();
    };
    window.addEventListener('message', receive);
    window.addEventListener('hashchange', changeSource);
    request();
    const poll = window.setInterval(request, 2_000);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('message', receive);
      window.removeEventListener('hashchange', changeSource);
    };
  }, []);
  return snapshot;
}
