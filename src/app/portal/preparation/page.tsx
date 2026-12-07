import { Suspense } from 'react';
import { PreparationPage } from '@/features/orders/components/preparation/preparation-page';

export default function PreparationRoute() {
  // The selected order lives in the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense><PreparationPage /></Suspense>;
}
