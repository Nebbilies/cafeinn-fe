import { handleInvitationResponse } from '@/features/events/server/invitation-response.server';

type Context = RouteContext<'/invitation-response/[invitationId]/[choice]'>;

export async function GET(request: Request, { params }: Context) {
  return handleInvitationResponse(request, await params);
}

export async function POST(request: Request, { params }: Context) {
  return handleInvitationResponse(request, await params);
}

export function HEAD() {
  return new Response(null, { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
