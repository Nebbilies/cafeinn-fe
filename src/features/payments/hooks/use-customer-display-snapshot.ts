'use client';

import { useEffect, useState } from 'react';
import { customerDisplayChannel, customerDisplaySource, idleSnapshot, parseDisplayMessage } from '../customer-display';
import type { CustomerDisplayMessage, CustomerDisplaySnapshot } from '../schemas/customer-display.schema';

/**
 * Display side of D7: idle in the server render and the first browser render (so hydration
 * matches); the channel opens in the effect and asks BH05 for its latest snapshot.
 */
export function useCustomerDisplaySnapshot() {
  const [snapshot, setSnapshot] = useState<CustomerDisplaySnapshot>(idleSnapshot);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    const connect = () => {
      channel?.close();
      channel = null;
      const source = customerDisplaySource(window.location.hash);
      if (!source) return;
      const opened = new BroadcastChannel(customerDisplayChannel(source));
      channel = opened;
      opened.onmessage = (event: MessageEvent) => {
        if (channel !== opened) return;
        const message = parseDisplayMessage(event.data);
        if (message?.type === 'snapshot') setSnapshot(message.snapshot);
      };
      opened.postMessage({ type: 'request' } satisfies CustomerDisplayMessage);
    };
    const changeSource = () => {
      setSnapshot(idleSnapshot);
      connect();
    };
    connect();
    window.addEventListener('hashchange', changeSource);
    return () => {
      window.removeEventListener('hashchange', changeSource);
      channel?.close();
      channel = null;
    };
  }, []);
  return snapshot;
}
