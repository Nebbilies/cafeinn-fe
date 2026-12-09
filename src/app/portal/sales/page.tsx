import { Suspense } from 'react';
import { PosPage } from '@/features/orders/components/pos/pos-page';

export default function SalesRoute() {
  // The POS reads its context from the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense><PosPage /></Suspense>;
}
