import { PublicInvitationResponseView } from '@/features/events/components/public-invitation-response';

export default async function PublicInvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <PublicInvitationResponseView token={token} />;
}
