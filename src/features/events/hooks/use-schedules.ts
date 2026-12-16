'use client';

import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/shared/api/api-error';
import { artistKeys } from '../api/artists.queries';
import { invitationKeys } from '../api/invitations.queries';
import { hasProgramAccess, programKeys, programRequest, verifyProgramSession } from '../api/programs.queries';
import { changeSchedule, retryNotice, type ScheduleAction } from '../api/schedules.api';
import { scheduleKeys, scheduleQueries } from '../api/schedules.queries';
import type { Program } from '../schemas/program.schema';
import type { ScheduleNotification } from '../schemas/schedule.schema';
import { useProgramAccess } from './use-programs';

export function useSchedulePages(id: number, page: number, selected: number | null) {
  const { scope, allowed } = useProgramAccess();
  const client = useQueryClient();
  const first = useQuery({ ...scheduleQueries.page(scope, id, 1), enabled: allowed });
  const history = useQuery({ ...scheduleQueries.page(scope, id, page), enabled: allowed && page !== 1 });
  const newest = first.data?.items[0];
  const versionId = selected ?? newest?.id;
  const detail = useQuery({
    ...scheduleQueries.detail(scope, id, versionId ?? 0), enabled: allowed && !!versionId, gcTime: 0,
  });
  const latestDetail = useQuery({
    ...scheduleQueries.detail(scope, id, newest?.id ?? 0), enabled: allowed && !!newest?.id, gcTime: 0,
  });
  const readVersion = (versionId: number) => client.fetchQuery(scheduleQueries.detail(scope, id, versionId));
  return { first, newest, page: page === 1 ? first : history, detail, latestDetail, versionId, readVersion };
}

export function useScheduleReview(id: number, versionId: number, revision: number) {
  const { scope, allowed } = useProgramAccess();
  return useQuery({ ...scheduleQueries.checklist(scope, id, versionId, revision), enabled: allowed, gcTime: 0 });
}

export function usePublicSchedule(id: number) {
  const { scope, allowed } = useProgramAccess();
  return useQuery({ ...scheduleQueries.public(scope, id), enabled: allowed });
}

export function useScheduleWrite(id: number) {
  const client = useQueryClient();
  const { scope } = useProgramAccess();
  const mutationKey = scheduleKeys.byProgram(scope, id);
  const busy = useIsMutating({ mutationKey, exact: true }) > 0;

  async function refresh(backgroundPublic = false) {
    if (!hasProgramAccess(client, scope)) return;
    if (backgroundPublic) {
      void client.invalidateQueries({ queryKey: mutationKey, predicate: query =>
        !['list', 'detail'].includes(String(query.queryKey[mutationKey.length])) });
      void client.invalidateQueries({ queryKey: invitationKeys.byProgram(scope, id) });
      void client.invalidateQueries({ queryKey: artistKeys.all });
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: programKeys.programs(scope) }),
      client.invalidateQueries({ queryKey: mutationKey, predicate: query =>
        !backgroundPublic || ['list', 'detail'].includes(String(query.queryKey[mutationKey.length])) }),
      ...(!backgroundPublic ? [
        client.invalidateQueries({ queryKey: invitationKeys.byProgram(scope, id) }),
        client.invalidateQueries({ queryKey: artistKeys.all }),
      ] : []),
    ]);
  }

  const write = useMutation({
    mutationKey, retry: false, networkMode: 'always',
    mutationFn: (input: ScheduleAction) => programRequest(client, scope, async () => {
      await verifyProgramSession(client, scope);
      const revision = input.action === 'save' ? input.draft.base.programRevision : input.programRevision;
      const current = client.getQueryData<Program>(programKeys.detail(scope, id));
      if (!current || current.id !== id || current.revision !== revision) throw new ApiError(409, 'STALE_PROGRAM');
      if (!scope) throw new Error('Session changed');
      return changeSchedule(id, input, scope.accountId);
    }),
    onSuccess: async ({ detail }, input) => {
      if (!hasProgramAccess(client, scope)) throw new Error('Session changed');
      if (detail) {
        const queryKey = scheduleKeys.detail(scope, id, detail.id);
        await client.cancelQueries({ queryKey });
        if (!hasProgramAccess(client, scope)) throw new Error('Session changed');
        client.setQueryData(queryKey, detail);
      }
      await refresh(input.action === 'save');
      if (!hasProgramAccess(client, scope)) throw new Error('Session changed');
    },
    onError: async error => {
      if (error instanceof ApiError && error.status < 500 && ![404, 409, 422].includes(error.status)) return;
      await refresh();
    },
  });
  // A second click can arrive before React renders the pending state.
  const mutate: typeof write.mutate = (input, options) => {
    if (!client.isMutating({ mutationKey, exact: true })) write.mutate(input, options);
  };
  return { ...write, mutate, busy, refresh };
}

export function useScheduleNotices(id: number, page: number) {
  const { scope, allowed } = useProgramAccess();
  const client = useQueryClient();
  const notices = useQuery({
    ...scheduleQueries.notices(scope, id, page), enabled: allowed,
    refetchInterval: query => query.state.data?.items.some(row =>
      row.status === 'PENDING' || row.status === 'SENDING') ? 10_000 : false,
  });
  const mutationKey = scheduleKeys.notices(scope, id);
  const retry = useMutation({
    mutationKey, retry: false, networkMode: 'always',
    mutationFn: (row: ScheduleNotification) => programRequest(client, scope, async () => {
      await verifyProgramSession(client, scope);
      return retryNotice(id, row);
    }),
    onSettled: async () => {
      if (hasProgramAccess(client, scope)) {
        await client.invalidateQueries({ queryKey: scheduleKeys.notices(scope, id) });
      }
    },
  });
  const mutate = (row: ScheduleNotification) => {
    if (!client.isMutating({ mutationKey, exact: true })) retry.mutate(row);
  };
  return { notices, retry: { ...retry, mutate } };
}
