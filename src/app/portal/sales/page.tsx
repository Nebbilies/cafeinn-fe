import { Suspense } from 'react';
import { SalesWorkspace } from '@/features/orders/components/sales-workspace';

export default function SalesRoute() {
  // The POS reads its context from the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense><SalesWorkspace /></Suspense>;
}
