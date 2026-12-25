import { LiveRefundsPage } from '@/features/refunds/components/live-refunds-page';
import { liveRefundsEnabled } from '@/shared/config/env';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { SalesRefundsPage } from '@/features/refunds/components/sales-refunds-page';

export const metadata: Metadata = { title: 'Yêu cầu hoàn' };

export default function SalesRefundsRoute() {
  // The list keeps its filters, tab and open request in the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense>{liveRefundsEnabled ? <LiveRefundsPage /> : <SalesRefundsPage />}</Suspense>;
}
