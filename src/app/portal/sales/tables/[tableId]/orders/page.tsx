import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { TableOrdersPage } from '@/features/orders/components/table-orders-page';
import { parsePositiveId } from '@/shared/utils/url-id';

export default async function TableOrdersRoute({ params }: { params: Promise<{ tableId: string }> }) {
  const tableId = parsePositiveId((await params).tableId);
  if (tableId === null) notFound();
  return <Suspense><TableOrdersPage tableId={tableId} /></Suspense>;
}
