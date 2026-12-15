import { EventWorkspacePage } from '@/features/events/components/event-workspace-page';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
};

export default async function EventDetailWorkspace({ params, searchParams }: Props) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  return <EventWorkspacePage key={id} rawId={id} showOverview={tab === 'overview'} />;
}
