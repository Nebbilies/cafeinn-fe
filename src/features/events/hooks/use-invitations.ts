'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { ApiError } from '@/shared/api/api-error';
import { handleAccessError } from '@/shared/api/query-access';
import { scheduleKeys } from '../api/schedules.queries';
import { artistKeys } from '../api/artists.queries';
import {
  createProgramInvitation,
  retryInvitationEmail,
  withdrawInvitation,
} from '../api/invitations.api';
import {
  invitationDetailQueryOptions,
  invitationKeys,
  invitationScope,
  isCurrentInvitationSession,
  programInvitationsQueryOptions,
} from '../api/invitations.queries';
import type { ArtistInvitation, CreateInvitationInput, InvitationListQuery } from '../schemas/invitation.schema';

function useInvitationAccess() {
  const client = useQueryClient();
  const session = useQuery({ ...sessionQuery, enabled: false });
  const scope = invitationScope(session.data);
  const { data: denied } = useQuery({
    queryKey: invitationKeys.access(scope),
    enabled: false,
    initialData: false,
  });
  return { client, scope, denied: denied || !scope };
}

export function useProgramInvitations(programId: number, query: InvitationListQuery, enabled = true) {
  const { client, scope, denied } = useInvitationAccess();
  const list = useQuery({
    ...programInvitationsQueryOptions(client, scope, programId, query),
    enabled: enabled && !denied,
  });
  return { ...list, denied };
}

export function useInvitationDetail(programId: number, id: number) {
  const { client, scope, denied } = useInvitationAccess();
  return useQuery({
    ...invitationDetailQueryOptions(client, scope, programId, id),
    enabled: !denied,
  });
}

function useInvitationWrite<T>(
  programId: number,
  request: (variables: T) => Promise<ArtistInvitation>,
) {
  const { client, scope } = useInvitationAccess();
  const accessKey = invitationKeys.access(scope);

  function requireAccess() {
    if (!isCurrentInvitationSession(client, scope) || client.getQueryData(accessKey)) {
      throw new Error('Invitation access changed');
    }
  }

  return useMutation({
    retry: false,
    mutationFn: async (variables: T) => {
      requireAccess();
      await client.fetchQuery({ ...sessionQuery, staleTime: 0 });
      requireAccess();
      const result = await request(variables);
      requireAccess();
      return result;
    },
    onSuccess: async () => {
      requireAccess();
      await Promise.all([
        client.invalidateQueries({ queryKey: invitationKeys.byProgram(scope, programId) }),
        client.invalidateQueries({ queryKey: artistKeys.all }),
        client.invalidateQueries({ queryKey: scheduleKeys.byProgram(scope, programId) }),
      ]);
      requireAccess();
    },
    onError: (error) => {
      if (!isCurrentInvitationSession(client, scope) || !(error instanceof ApiError)) return;
      if (error.code === 'SCHEDULE_DRAFT_UNAVAILABLE' || error.code === 'STALE_PROGRAM') {
        void client.invalidateQueries({ queryKey: scheduleKeys.byProgram(scope, programId) });
      }
      if (error.code === 'ORIGIN_REJECTED') return;
      handleAccessError(client, invitationKeys.data(scope), accessKey, error);
      if (error.status === 401) client.setQueryData(sessionQuery.queryKey, null);
    },
  });
}

export function useCreateInvitation(programId: number) {
  return useInvitationWrite(programId, (body: CreateInvitationInput) =>
    createProgramInvitation(programId, body),
  );
}

type InvitationAction =
  | { kind: 'retry'; id: number; confirmUncertainAttempt?: number }
  | { kind: 'withdraw'; id: number; reason: string };

export function useInvitationAction(programId: number) {
  return useInvitationWrite(programId, (action: InvitationAction) =>
    action.kind === 'retry'
      ? retryInvitationEmail(programId, action.id, action.confirmUncertainAttempt)
      : withdrawInvitation(programId, action.id, action.reason),
  );
}
