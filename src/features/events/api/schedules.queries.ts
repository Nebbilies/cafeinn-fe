import { queryOptions } from '@tanstack/react-query';
import { getPublishChecklist, listProgramSchedules } from './schedules.api';

export const scheduleKeys = {
  all: ['private', 'schedules'] as const,
  byProgram: (programId: number) => [...scheduleKeys.all, 'program', programId] as const,
  checklist: (versionId: number) => [...scheduleKeys.all, 'checklist', versionId] as const,
};

export function programSchedulesQueryOptions(programId: number) {
  return queryOptions({
    queryKey: scheduleKeys.byProgram(programId),
    queryFn: ({ signal }) => listProgramSchedules(programId, signal),
    retry: false,
  });
}

export function publishChecklistQueryOptions(versionId: number) {
  return queryOptions({
    queryKey: scheduleKeys.checklist(versionId),
    queryFn: ({ signal }) => getPublishChecklist(versionId, signal),
    retry: false,
  });
}
