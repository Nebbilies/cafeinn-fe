import { ApiError } from '../../../shared/api/api-error.ts';
import { errorKey, staffRequest } from '../../auth/api/auth.api.ts';
import {
  invitationPageSchema,
  invitationSchema,
  type ArtistInvitation,
  type CreateInvitationInput,
  type InvitationListQuery,
  type InvitationPage,
} from '../schemas/invitation.schema.ts';

const invitationDomainErrorCodes = new Set([
  'INVALID_INPUT',
  'DUPLICATE_IDENTIFIER',
  'SESSION_REQUIRED',
  'ORIGIN_REJECTED',
  'PROGRAM_NOT_FOUND',
  'PROGRAM_NOT_ELIGIBLE',
  'STALE_PROGRAM',
  'SCHEDULE_DRAFT_UNAVAILABLE',
  'AREA_NOT_FOUND',
  'AREA_UNAVAILABLE',
  'ARTIST_UNAVAILABLE',
  'INVALID_INVITATION_INTERVAL',
  'INVITATION_CONFLICT',
  'INVITATION_NOT_FOUND',
  'INVITATION_LINKS_UNAVAILABLE',
  'PUBLIC_ORIGIN_UNAVAILABLE',
  'DELIVERY_ALREADY_SUCCEEDED',
  'DELIVERY_CONFIRMATION_REQUIRED',
  'DELIVERY_ATTEMPT_CHANGED',
  'DELIVERY_RECIPIENT_CHANGED',
  'DELIVERY_ATTEMPT_UNAVAILABLE',
  'DELIVERY_OUTCOME_UNRECORDED',
  'DELIVERY_STATE_UNAVAILABLE',
]);

export function invitationErrorKey(error: unknown): string {
  if (error instanceof ApiError && error.code && invitationDomainErrorCodes.has(error.code)) {
    return 'events.invitations.errors.' + error.code;
  }
  return errorKey(error);
}

export function invitationWarningKey(code: string) {
  return invitationDomainErrorCodes.has(code)
    ? 'events.invitations.errors.' + code
    : 'events.invitations.checkDelivery';
}

function invitationsPath(programId: number) {
  return `/programs/${programId}/invitations`;
}

export async function listProgramInvitations(
  programId: number,
  query: InvitationListQuery,
  signal: AbortSignal,
): Promise<InvitationPage> {
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  if (query.status) params.set('status', query.status);
  if (query.artistId !== undefined) params.set('artistId', String(query.artistId));
  if (query.startsAfter) params.set('startsAfter', query.startsAfter);
  if (query.endsBefore) params.set('endsBefore', query.endsBefore);
  return invitationPageSchema.parse(
    await staffRequest(`${invitationsPath(programId)}?${params}`, 'GET', undefined, signal),
  );
}

export async function getProgramInvitation(
  programId: number,
  id: number,
  signal: AbortSignal,
): Promise<ArtistInvitation> {
  return invitationSchema.parse(
    await staffRequest(`${invitationsPath(programId)}/${id}`, 'GET', undefined, signal),
  );
}

export async function createProgramInvitation(
  programId: number,
  body: CreateInvitationInput,
): Promise<ArtistInvitation> {
  return invitationSchema.parse(await staffRequest(invitationsPath(programId), 'POST', body));
}

export async function retryInvitationEmail(
  programId: number,
  id: number,
  confirmUncertainAttempt?: number,
): Promise<ArtistInvitation> {
  const body = confirmUncertainAttempt === undefined ? {} : { confirmUncertainAttempt };
  return invitationSchema.parse(
    await staffRequest(`${invitationsPath(programId)}/${id}/retry-email`, 'POST', body),
  );
}

export async function withdrawInvitation(
  programId: number,
  id: number,
  reason: string,
): Promise<ArtistInvitation> {
  return invitationSchema.parse(
    await staffRequest(`${invitationsPath(programId)}/${id}/withdraw`, 'POST', { reason }),
  );
}
