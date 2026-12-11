import type { Metadata } from 'next';
import { CustomerDisplayGate } from '@/features/payments/components/customer-display-gate';

export const metadata: Metadata = { title: 'Màn khách · CafeInn' };

/** Outside `/portal`: the customer must not see the portal shell (D13). */
export default function CustomerDisplayRoute() {
  return <CustomerDisplayGate />;
}
