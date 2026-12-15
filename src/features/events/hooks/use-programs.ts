'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { getDirectoryRecord, listAreaOptions, type AreaRecord } from '@/features/tables/api/tables.api';
import {
  createProgram,
  createRecurringBatch,
  deleteProgram,
  previewRecurringBatch,
  updateProgram,
} from '../api/programs.api';
import {
  programDetailQueryOptions,
  programKeys,
  programsListQueryOptions,
} from '../api/programs.queries';
import type { ProgramListQuery } from '../schemas/program.schema';

const acousticAreaFilters = { kind: 'ACOUSTIC', status: 'ACTIVE' } as const;
const noAreas: AreaRecord[] = [];

export function useProgramArea(initialId: number | null = null) {
  const { data: session } = useQuery(sessionQuery);
  const scope = ['private', 'program-areas', session?.id, session?.sessionGeneration] as const;
  const [selectedId, setAreaId] = useState(initialId);
  const list = useQuery({
    queryKey: [...scope, 'options', acousticAreaFilters],
    queryFn: ({ signal }) => listAreaOptions(signal, acousticAreaFilters),
    enabled: Boolean(session),
    retry: false,
  });
  const areas = list.data ?? noAreas;
  const selectedIsActive = areas.some(({ id }) => id === selectedId);
  const usingSavedArea = selectedId !== null && selectedId === initialId;
  const savedArea = useQuery({
    queryKey: [...scope, 'detail', initialId],
    queryFn: ({ signal }) => getDirectoryRecord('areas', initialId ?? 0, signal),
    enabled: Boolean(session) && !list.isPending && usingSavedArea && !selectedIsActive,
    retry: false,
  });

  const defaultId = selectedId === null && areas.length === 1 ? areas[0].id : null;
  const areaId = selectedIsActive || usingSavedArea ? selectedId : defaultId;

  return { areaId, setAreaId, areas, list, savedArea: usingSavedArea ? savedArea.data : undefined };
}

export function usePrograms(query: ProgramListQuery, enabled = true) {
  return useQuery({
    ...programsListQueryOptions(query),
    enabled,
  });
}

export function useProgramDetail(id: number | null) {
  return useQuery({
    ...programDetailQueryOptions(id ?? 0),
    enabled: id !== null,
    gcTime: 0,
  });
}

export function useCreateProgram() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: unknown) => createProgram(body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: programKeys.all });
    },
  });
}

export function useUpdateProgram() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: unknown }) => updateProgram(id, body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: programKeys.all });
    },
  });
}

export function useDeleteProgram() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, revision }: { id: number; revision: number }) =>
      deleteProgram(id, revision),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: programKeys.all });
    },
  });
}

export function usePreviewRecurringBatch() {
  return useMutation({
    mutationFn: (body: unknown) => previewRecurringBatch(body),
  });
}

export function useCreateRecurringBatch() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: unknown) => createRecurringBatch(body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: programKeys.all });
    },
  });
}
