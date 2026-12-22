import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PaymentPage } from '@/features/payments/components/payment-page';

export const metadata: Metadata = { title: 'Thanh toán' };

export default function LivePaymentRoute() {
  return <Suspense><PaymentPage liveOnly /></Suspense>;
}
