import type { Metadata } from 'next';
import { LiveReconciliationPage } from '@/features/payments/components/live-reconciliation-page';

export const metadata: Metadata = { title: 'Đối soát thanh toán' };

export default function PaymentReconciliationRoute() {
  return <LiveReconciliationPage />;
}
