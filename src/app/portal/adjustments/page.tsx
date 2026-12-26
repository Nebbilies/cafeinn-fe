import { LiveRefundsPage } from '@/features/refunds/components/live-refunds-page';
import { liveRefundsEnabled } from '@/shared/config/env';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdjustmentsPage } from '@/features/refunds/components/adjustments-page';

export const metadata: Metadata = { title: 'Duyệt điều chỉnh' };

export default function AdjustmentsRoute() {
  // AD05 keeps its filters and the open request in the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense>{liveRefundsEnabled ? <LiveRefundsPage review /> : <AdjustmentsPage />}</Suspense>;
}
