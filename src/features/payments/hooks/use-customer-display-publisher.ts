'use client';

import { useEffect, useRef } from 'react';
import { customerDisplayChannel, idleSnapshot, parseDisplayMessage } from '../customer-display';
import type { CustomerDisplayMessage, CustomerDisplaySnapshot } from '../schemas/customer-display.schema';

/**
 * BH05 side of D7: publishes the snapshot after every change and answers a display's `request`
 * with the latest one. When BH05 closes, the display goes back to idle (CD2).
 */
export function useCustomerDisplayPublisher(snapshot: CustomerDisplaySnapshot) {
  const latest = useRef(snapshot);
  const channel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const opened = new BroadcastChannel(customerDisplayChannel);
    channel.current = opened;
    opened.onmessage = (event: MessageEvent) => {
      if (parseDisplayMessage(event.data)?.type === 'request') {
        opened.postMessage({ type: 'snapshot', snapshot: latest.current } satisfies CustomerDisplayMessage);
      }
    };
    return () => {
      opened.postMessage({ type: 'snapshot', snapshot: idleSnapshot } satisfies CustomerDisplayMessage);
      opened.close();
      channel.current = null;
    };
  }, []);

  const serialized = JSON.stringify(snapshot);
  useEffect(() => {
    latest.current = JSON.parse(serialized) as CustomerDisplaySnapshot;
    channel.current?.postMessage({ type: 'snapshot', snapshot: latest.current } satisfies CustomerDisplayMessage);
  }, [serialized]);
}
