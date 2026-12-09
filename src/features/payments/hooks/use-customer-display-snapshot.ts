'use client';

import { useEffect, useState } from 'react';
import { customerDisplayChannel, idleSnapshot, parseDisplayMessage } from '../customer-display';
import type { CustomerDisplayMessage, CustomerDisplaySnapshot } from '../schemas/customer-display.schema';

/**
 * Display side of D7: idle in the server render and the first browser render (so hydration
 * matches); the channel opens in the effect and asks BH05 for its latest snapshot.
 */
export function useCustomerDisplaySnapshot() {
  const [snapshot, setSnapshot] = useState<CustomerDisplaySnapshot>(idleSnapshot);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(customerDisplayChannel);
    channel.onmessage = (event: MessageEvent) => {
      const message = parseDisplayMessage(event.data);
      if (message?.type === 'snapshot') setSnapshot(message.snapshot);
    };
    channel.postMessage({ type: 'request' } satisfies CustomerDisplayMessage);
    return () => channel.close();
  }, []);
  return snapshot;
}
