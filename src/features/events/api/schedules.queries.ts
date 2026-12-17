import { queryOptions } from '@tanstack/react-query';
import { programKeys, programRequest, type programScope } from './programs.queries';
import { getChecklist, getPublicSchedule, getSchedule, listNotices, listProgramSchedules } from './schedules.api';

type Scope = ReturnType<typeof programScope>;

// Share the program access boundary so a denial evicts all schedule data for this login.
export const scheduleKeys = {
  byProgram: (scope: Scope, id: number) => [...programKeys.data(scope), 'schedules', id] as const,
  detail: (scope: Scope, id: number, versionId: number) =>
    [...scheduleKeys.byProgram(scope, id), 'detail', versionId] as const,
  notices: (scope: Scope, id: number) => [...scheduleKeys.byProgram(scope, id), 'notices'] as const,
};

function read<T>(scope: Scope, queryKey: readonly unknown[], request: (signal: AbortSignal) => Promise<T>) {
  return queryOptions({
    queryKey,
    queryFn: ({ client, signal }) => programRequest(client, scope, () => request(signal), signal),
    retry: false, staleTime: 0, refetchOnWindowFocus: 'always',
  });
}

export const scheduleQueries = {
  page: (scope: Scope, id: number, page: number) =>
    read(scope, [...scheduleKeys.byProgram(scope, id), 'list', page, 10], signal => listProgramSchedules(id, page, signal)),
  detail: (scope: Scope, id: number, versionId: number) =>
    read(scope, scheduleKeys.detail(scope, id, versionId), signal => getSchedule(id, versionId, signal)),
  checklist: (scope: Scope, id: number, versionId: number, revision: number) =>
    read(scope, [...scheduleKeys.byProgram(scope, id), 'checklist', versionId, revision],
      signal => getChecklist(id, versionId, signal)),
  notices: (scope: Scope, id: number, page: number) =>
    read(scope, [...scheduleKeys.notices(scope, id), page, 10], signal => listNotices(id, page, signal)),
  public: (scope: Scope, id: number) => queryOptions({
    queryKey: [...scheduleKeys.byProgram(scope, id), 'public'],
    queryFn: ({ signal }) => getPublicSchedule(id, signal), retry: false, refetchOnWindowFocus: 'always',
  }),
};
