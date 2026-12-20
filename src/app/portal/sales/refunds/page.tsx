import { Suspense } from 'react';
import type { Metadata } from 'next';
import { SalesRefundsPage } from '@/features/refunds/components/sales-refunds-page';

export const metadata: Metadata = { title: 'Yêu cầu hoàn' };

export default function SalesRefundsRoute() {
  // The list keeps its filters, tab and open request in the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense><SalesRefundsPage /></Suspense>;
}
