import { queryOptions } from '@tanstack/react-query';
import { listProgramInvitations } from './invitations.api';

export const invitationKeys = {
  all: ['private', 'invitations'] as const,
  byProgram: (programId: number) => [...invitationKeys.all, 'program', programId] as const,
};

export function programInvitationsQueryOptions(programId: number) {
  return queryOptions({
    queryKey: invitationKeys.byProgram(programId),
    queryFn: ({ signal }) => listProgramInvitations(programId, signal),
    retry: false,
  });
}
