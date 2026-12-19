import { Suspense } from 'react';
import { CatalogPage } from '@/features/public-events/components/catalog-page';

export default function EventsPage() {
  return <Suspense><CatalogPage /></Suspense>;
}
