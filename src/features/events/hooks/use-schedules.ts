'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { artistKeys } from '../api/artists.queries';
import { programKeys } from '../api/programs.queries';
import {
  attachSlotAssignment,
  cancelProgram,
  createScheduleSlot,
  createScheduleVersion,
  deleteScheduleSlot,
  finalizeScheduleVersion,
  publishProgram,
  removeSlotAssignment,
  updateScheduleSlot,
} from '../api/schedules.api';
import {
  programSchedulesQueryOptions,
  publishChecklistQueryOptions,
  scheduleKeys,
} from '../api/schedules.queries';

export function useProgramSchedules(programId: number | null, enabled = true) {
  return useQuery({
    ...programSchedulesQueryOptions(programId ?? 0),
    enabled: enabled && programId !== null,
  });
}

export function usePublishChecklist(versionId: number | null, enabled = true) {
  return useQuery({
    ...publishChecklistQueryOptions(versionId ?? 0),
    enabled: enabled && versionId !== null,
    gcTime: 0,
  });
}

export function useCreateScheduleVersion(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { reason?: string; cloneFromVersionId?: number }) =>
      createScheduleVersion(programId, body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) });
    },
  });
}

export function useCreateScheduleSlot(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, body }: { versionId: number; body: unknown }) =>
      createScheduleSlot(versionId, body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) });
    },
  });
}

export function useUpdateScheduleSlot(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      versionId,
      slotId,
      body,
    }: {
      versionId: number;
      slotId: number;
      body: unknown;
    }) => updateScheduleSlot(versionId, slotId, body),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) });
    },
  });
}

export function useDeleteScheduleSlot(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ versionId, slotId }: { versionId: number; slotId: number }) =>
      deleteScheduleSlot(versionId, slotId),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) });
    },
  });
}

export function useAttachSlotAssignment(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      versionId,
      slotId,
      body,
    }: {
      versionId: number;
      slotId: number;
      body: { artistId: number; invitationId?: number | null };
    }) => attachSlotAssignment(versionId, slotId, body),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) }),
        client.invalidateQueries({ queryKey: artistKeys.all }),
      ]);
    },
  });
}

export function useRemoveSlotAssignment(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      versionId,
      slotId,
      artistId,
    }: {
      versionId: number;
      slotId: number;
      artistId: number;
    }) => removeSlotAssignment(versionId, slotId, artistId),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) }),
        client.invalidateQueries({ queryKey: artistKeys.all }),
      ]);
    },
  });
}

export function useFinalizeScheduleVersion(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (versionId: number) => finalizeScheduleVersion(versionId),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) });
    },
  });
}

export function usePublishProgram(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (scheduleVersionId: number) => publishProgram(programId, scheduleVersionId),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) }),
        client.invalidateQueries({ queryKey: programKeys.all }),
      ]);
    },
  });
}

export function useCancelProgram(programId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) => cancelProgram(programId, reason),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: scheduleKeys.byProgram(programId) }),
        client.invalidateQueries({ queryKey: programKeys.all }),
      ]);
    },
  });
}
