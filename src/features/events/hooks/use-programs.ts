'use client';

import { useEffect } from 'react';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { ApiError } from '@/shared/api/api-error';
import {
  createProgram,
  createRecurringBatch,
  deleteProgram,
  isUncertainProgramWrite,
  previewRecurringBatch,
  updateProgram,
} from '../api/programs.api';
import {
  acousticAreaOptions,
  hasProgramAccess,
  programDetailQueryOptions,
  programKeys,
  programRequest,
  programScope,
  programsListQueryOptions,
} from '../api/programs.queries';
import type { ProgramListQuery, UpdateProgramInput } from '../schemas/program.schema';

export function useProgramAccess() {
  const session = useQuery({ ...sessionQuery, enabled: false });
  const scope = programScope(session.data);
  const { data: denied } = useQuery({
    queryKey: programKeys.access(scope),
    queryFn: skipToken,
    initialData: false,
  });
  return { scope, allowed: !!scope && !denied, session: session.data };
}

export function usePrograms(query: ProgramListQuery, enabled = true) {
  const { scope, allowed } = useProgramAccess();
  return useQuery({ ...programsListQueryOptions(scope, query), enabled: allowed && enabled });
}

export function useProgramDetail(id: number | null, onMissing?: () => void) {
  const { scope, allowed } = useProgramAccess();
  const detail = useQuery({ ...programDetailQueryOptions(scope, id ?? 0), enabled: allowed && id !== null });
  useEffect(() => {
    if (detail.error instanceof ApiError && detail.error.code === 'PROGRAM_NOT_FOUND') onMissing?.();
  }, [detail.error, onMissing]);
  return detail;
}

export function useProgramAreas() {
  const { scope, allowed } = useProgramAccess();
  const query = useQuery({ ...acousticAreaOptions(scope), enabled: allowed });
  const areas = query.data ?? [];
  // Older program servers accept area IDs but do not expose the area directory.
  const manual = query.error instanceof ApiError && query.error.status === 404;
  return {
    areas,
    manual,
    error: query.isError && !manual,
    loading: query.isFetching,
    paused: query.isPaused,
    retry: query.refetch,
    name: (id: number) => areas.find(area => area.id === id)?.name,
    available: (id: number) => manual ? id > 0 : query.isSuccess && areas.some(area => area.id === id),
  };
}

function useProgramWrite<Input, Result>(
  request: (input: Input) => Promise<Result>,
  operation: 'preview' | 'write' | 'delete' = 'write',
) {
  const client = useQueryClient();
  const { scope } = useProgramAccess();

  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (input: Input) => programRequest(client, scope, () => request(input)),
    onSuccess: async () => {
      if (!hasProgramAccess(client, scope)) throw new Error('Program session changed');
      if (operation === 'preview') return;
      const queryKey = operation === 'delete' ? programKeys.lists(scope) : programKeys.programs(scope);
      await client.invalidateQueries({ queryKey });
      if (!hasProgramAccess(client, scope)) throw new Error('Program session changed');
    },
    onError: async error => {
      if (!hasProgramAccess(client, scope)) return;
      if (error instanceof ApiError && ['AREA_UNAVAILABLE', 'AREA_NOT_FOUND'].includes(error.code)) {
        await client.invalidateQueries({ queryKey: programKeys.areas(scope) });
      } else if (operation !== 'preview' && (isUncertainProgramWrite(error) ||
          (error instanceof ApiError && (error.status === 409 || error.code === 'PROGRAM_NOT_FOUND')))) {
        await client.invalidateQueries({ queryKey: programKeys.programs(scope) });
      }
    },
  });
}

export function useCreateProgram() {
  return useProgramWrite(createProgram);
}

export function useUpdateProgram() {
  return useProgramWrite(({ id, body }: { id: number; body: UpdateProgramInput | FormData }) => updateProgram(id, body));
}

export function useDeleteProgram() {
  return useProgramWrite(({ id, revision }: { id: number; revision: number }) => deleteProgram(id, revision), 'delete');
}

export function usePreviewRecurringBatch() {
  return useProgramWrite(previewRecurringBatch, 'preview');
}

export function useCreateRecurringBatch() {
  return useProgramWrite(createRecurringBatch);
}
