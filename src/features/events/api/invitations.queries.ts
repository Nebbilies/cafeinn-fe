import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { sessionQuery } from '../../auth/api/auth.api.ts';
import { ApiError } from '../../../shared/api/api-error.ts';
import { accessControlledQuery } from '../../../shared/api/query-access.ts';
import type { InvitationListQuery } from '../schemas/invitation.schema.ts';
import { getProgramInvitation, listProgramInvitations } from './invitations.api.ts';

type InvitationSession = { id: number; sessionGeneration: string; permissions: string[] };

export function invitationScope(session: InvitationSession | null | undefined) {
  return session?.permissions.includes('events.manage')
    ? { accountId: session.id, generation: session.sessionGeneration }
    : null;
}

type Scope = ReturnType<typeof invitationScope>;

export const invitationKeys = {
  all: ['private', 'invitations'] as const,
  session: (scope: Scope) => [...invitationKeys.all, scope?.accountId, scope?.generation] as const,
  access: (scope: Scope) => [...invitationKeys.session(scope), 'denied'] as const,
  data: (scope: Scope) => [...invitationKeys.session(scope), 'data'] as const,
  byProgram: (scope: Scope, programId: number) =>
    [...invitationKeys.data(scope), programId] as const,
};

export function isCurrentInvitationSession(client: QueryClient, scope: Scope) {
  const current = invitationScope(client.getQueryData(sessionQuery.queryKey));
  return !!scope && current?.accountId === scope.accountId && current.generation === scope.generation;
}

function invitationRead<T>(
  client: QueryClient,
  scope: Scope,
  request: (signal: AbortSignal) => Promise<T>,
) {
  return accessControlledQuery(client, invitationKeys.data(scope), invitationKeys.access(scope), async signal => {
    if (!isCurrentInvitationSession(client, scope)) throw new Error('Invitation session changed');
    try {
      const data = await request(signal);
      if (!isCurrentInvitationSession(client, scope)) throw new Error('Invitation session changed');
      return data;
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.status === 401 &&
        isCurrentInvitationSession(client, scope)) {
        client.setQueryData(sessionQuery.queryKey, null);
      }
      throw error;
    }
  });
}

export function programInvitationsQueryOptions(
  client: QueryClient,
  scope: Scope,
  programId: number,
  query: InvitationListQuery,
) {
  return queryOptions({
    queryKey: [...invitationKeys.byProgram(scope, programId), 'list', query] as const,
    queryFn: invitationRead(client, scope, signal => listProgramInvitations(programId, query, signal)),
    retry: false,
  });
}

export function invitationDetailQueryOptions(
  client: QueryClient,
  scope: Scope,
  programId: number,
  invitationId: number,
) {
  return queryOptions({
    queryKey: [...invitationKeys.byProgram(scope, programId), 'detail', invitationId] as const,
    queryFn: invitationRead(client, scope, signal => getProgramInvitation(programId, invitationId, signal)),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
}
