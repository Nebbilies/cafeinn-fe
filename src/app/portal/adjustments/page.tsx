import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdjustmentsPage } from '@/features/refunds/components/adjustments-page';

export const metadata: Metadata = { title: 'Duyệt điều chỉnh' };

export default function AdjustmentsRoute() {
  // AD05 keeps its filters and the open request in the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense><AdjustmentsPage /></Suspense>;
}
