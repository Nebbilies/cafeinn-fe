import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { ProgramDetail } from '@/features/public-events/components/program-detail';

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) notFound();
  return <Suspense><ProgramDetail id={Number(id)} /></Suspense>;
}
