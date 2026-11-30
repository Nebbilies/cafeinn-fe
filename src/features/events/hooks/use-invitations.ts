'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { artistKeys } from '../api/artists.queries';
import {
  createProgramInvitation,
  resendInvitation,
  supersedeInvitation,
} from '../api/invitations.api';
import { invitationKeys, programInvitationsQueryOptions } from '../api/invitations.queries';

export function useProgramInvitations(programId: number | null, enabled = true) {
  return useQuery({
    ...programInvitationsQueryOptions(programId ?? 0),
    enabled: enabled && programId !== null,
  });
}

export function useCreateInvitation(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: unknown) => createProgramInvitation(programId, body),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: invitationKeys.byProgram(programId) }),
        client.invalidateQueries({ queryKey: artistKeys.all }),
      ]);
    },
  });
}

export function useResendInvitation(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => resendInvitation(id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: invitationKeys.byProgram(programId) });
    },
  });
}

export function useSupersedeInvitation(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      supersedeInvitation(id, reason),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: invitationKeys.byProgram(programId) });
    },
  });
}
