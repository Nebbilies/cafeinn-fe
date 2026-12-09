import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PaymentPage } from '@/features/payments/components/payment-page';

export const metadata: Metadata = { title: 'Thanh toán' };

export default function PaymentRoute() {
  // BH05 reads the order from the URL (useSearchParams), which needs a Suspense boundary.
  return <Suspense><PaymentPage /></Suspense>;
}
