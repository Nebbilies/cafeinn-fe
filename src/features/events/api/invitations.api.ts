import { ApiError } from '@/shared/api/api-error';
import { requestJson } from '@/shared/api/http-client';
import { publicEnvironment } from '@/shared/config/env';
import { errorKey, staffRequest } from '@/features/auth/api/auth.api';
import {
  invitationListSchema,
  invitationSchema,
  publicInvitationResponseSchema,
  type ArtistInvitation,
  type PublicInvitationResponse,
} from '../schemas/invitation.schema';

const invitationDomainErrorCodes = new Set([
  'PROGRAM_NOT_FOUND',
  'ARTIST_NOT_FOUND',
  'ARTIST_INACTIVE',
  'INVITATION_DUPLICATE_ACTIVE',
  'INVITATION_TIME_OUT_OF_RANGE',
  'INVITATION_NOT_PENDING',
  'INVITATION_NOT_FOUND',
  'INVITATION_TOKEN_INVALID',
]);

export function invitationErrorKey(error: unknown): string {
  if (error instanceof ApiError && error.code && invitationDomainErrorCodes.has(error.code)) {
    return 'events.invitations.errors.' + error.code;
  }
  return errorKey(error);
}

export async function listProgramInvitations(
  programId: number,
  signal: AbortSignal,
): Promise<ArtistInvitation[]> {
  return invitationListSchema.parse(
    await staffRequest(`/programs/${programId}/invitations`, 'GET', undefined, signal),
  );
}

export async function createProgramInvitation(
  programId: number,
  body: unknown,
): Promise<ArtistInvitation> {
  return invitationSchema.parse(
    await staffRequest(`/programs/${programId}/invitations`, 'POST', body),
  );
}

export async function resendInvitation(id: number): Promise<ArtistInvitation> {
  return invitationSchema.parse(await staffRequest(`/invitations/${id}/resend`, 'POST'));
}

export async function supersedeInvitation(id: number, reason: string): Promise<ArtistInvitation> {
  return invitationSchema.parse(
    await staffRequest(`/invitations/${id}/supersede`, 'POST', { reason }),
  );
}

/**
 * Public unauthenticated endpoint called when an artist opens their accept/decline email link.
 * Triggered via POST on client mount so email security scanners prefetching GET/HEAD cannot consume the token.
 */
export async function respondToInvitation(
  token: string,
  signal?: AbortSignal,
): Promise<PublicInvitationResponse> {
  return publicInvitationResponseSchema.parse(
    await requestJson(
      `${publicEnvironment.apiBaseUrl}/public/invitations/${encodeURIComponent(token)}/respond`,
      {
        method: 'POST',
        cache: 'no-store',
        signal,
      },
    ),
  );
}
