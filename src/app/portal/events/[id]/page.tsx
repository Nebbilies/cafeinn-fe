import { EventWorkspacePage } from '@/features/events/components/event-workspace-page';

export default async function EventDetailWorkspace({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EventWorkspacePage rawId={id} />;
}
