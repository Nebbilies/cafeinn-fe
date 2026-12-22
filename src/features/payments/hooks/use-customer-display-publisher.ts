'use client';

import { useEffect, useRef, useState } from 'react';
import { createDisplayPublisher, customerDisplayTabSource } from '../customer-display';
import type { CustomerDisplaySnapshot } from '../schemas/customer-display.schema';

/**
 * BH05 side of D7: publishes the snapshot after every change and answers a display's `request`.
 * When BH05 unmounts or its tab closes, the display goes back to idle (CD2).
 */
export function useCustomerDisplayPublisher(snapshot: CustomerDisplaySnapshot) {
  const publisher = useRef<ReturnType<typeof createDisplayPublisher> | null>(null);
  const serialized = JSON.stringify(snapshot);
  const latest = useRef(serialized);
  const [source, setSource] = useState<string>();

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let active = true;
    void customerDisplayTabSource().then((claimed) => {
      if (!active) return;
      const opened = createDisplayPublisher(window, claimed);
      publisher.current = opened;
      opened.publish(JSON.parse(latest.current) as CustomerDisplaySnapshot);
      setSource(claimed);
    });
    return () => {
      active = false;
      publisher.current?.dispose();
      publisher.current = null;
    };
  }, []);

  useEffect(() => {
    latest.current = serialized;
    publisher.current?.publish(JSON.parse(serialized) as CustomerDisplaySnapshot);
  }, [serialized]);
  return source;
}
