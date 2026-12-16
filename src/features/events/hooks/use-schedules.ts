'use client';

import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/shared/api/api-error';
import { artistKeys } from '../api/artists.queries';
import { invitationKeys } from '../api/invitations.queries';
import { hasProgramAccess, programDetailQueryOptions, programKeys, programRequest, verifyProgramSession } from '../api/programs.queries';
import { changeSchedule, retryNotice, type ScheduleAction } from '../api/schedules.api';
import { scheduleKeys, scheduleQueries } from '../api/schedules.queries';
import type { Program } from '../schemas/program.schema';
import type { ScheduleNotification } from '../schemas/schedule.schema';
import { useProgramAccess } from './use-programs';

export function useSchedulePages(id: number, page: number, selected: number | null) {
  const { scope, allowed } = useProgramAccess();
  const first = useQuery({ ...scheduleQueries.page(scope, id, 1), enabled: allowed });
  const history = useQuery({ ...scheduleQueries.page(scope, id, page), enabled: allowed && page !== 1 });
  const newest = first.data?.items[0];
  const versionId = selected ?? newest?.id;
  const detail = useScheduleVersion(id, versionId);
  const latestDetail = useScheduleVersion(id, newest?.id);
  return { first, newest, page: page === 1 ? first : history, detail, latestDetail, versionId };
}

export function useScheduleVersion(id: number, versionId: number | null | undefined) {
  const { scope, allowed } = useProgramAccess();
  return useQuery({
    ...scheduleQueries.detail(scope, id, versionId ?? 0), enabled: allowed && !!versionId, gcTime: 0,
  });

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

  function refresh() {
    if (!hasProgramAccess(client, scope)) return;
    const keys = [programKeys.programs(scope), mutationKey, invitationKeys.byProgram(scope, id), artistKeys.all];
    for (const queryKey of keys) void client.invalidateQueries({ queryKey });
  }

  async function readCurrent(versionId?: number) {
    const program = programDetailQueryOptions(scope, id);
    const first = scheduleQueries.page(scope, id, 1);
    await Promise.all([program, first].map(({ queryKey }) => client.cancelQueries({ queryKey, exact: true })));
    const [current, history] = await Promise.all([
      client.fetchQuery({ ...program, networkMode: 'always' }),
      client.fetchQuery({ ...first, networkMode: 'always' }),
    ]);
    const latestId = history.items[0]?.id;
    if (!latestId) return { latest: null, selected: null };

    async function readVersion(targetId: number) {
      const options = scheduleQueries.detail(scope, id, targetId);
      await client.cancelQueries({ queryKey: options.queryKey, exact: true });
      return client.fetchQuery({ ...options, networkMode: 'always' });
    }

    const [latest, selected] = await Promise.all([
      readVersion(latestId),
      versionId && versionId !== latestId ? readVersion(versionId).catch(error => {
        if (error instanceof ApiError && error.code === 'SCHEDULE_VERSION_NOT_FOUND') return null;
        throw error;
      }) : undefined,
    ]);
    if (latest.programRevision !== current.revision) throw new ApiError(409, 'STALE_PROGRAM');
    return { latest, selected: selected === undefined ? latest : selected };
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
    onSuccess: async ({ detail }) => {
      if (!hasProgramAccess(client, scope)) throw new Error('Session changed');
      if (detail) {
        const queryKey = scheduleKeys.detail(scope, id, detail.id);
        await client.cancelQueries({ queryKey });
        if (!hasProgramAccess(client, scope)) throw new Error('Session changed');
        client.setQueryData(queryKey, detail);
      }
      refresh();
      if (!hasProgramAccess(client, scope)) throw new Error('Session changed');
    },
    onError: error => {
      if (error instanceof ApiError && error.status < 500 && ![404, 409, 422].includes(error.status)) return;
      refresh();
    },
  });
  // A second click can arrive before React renders the pending state.
  const mutate: typeof write.mutate = (input, options) => {
    if (!client.isMutating({ mutationKey, exact: true })) write.mutate(input, options);
  };
  return { ...write, mutate, busy, readCurrent };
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
