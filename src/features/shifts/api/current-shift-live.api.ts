import { z } from 'zod';
import { queryOptions } from '@tanstack/react-query';
import { shiftKeys } from '../shift-keys.ts';
import { ApiError } from '../../../shared/api/api-error.ts';
import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';

const currentShiftResponse = z.object({
  shift: z.object({
    id: z.int().positive(),
    openedAt: z.iso.datetime(),
    openingBalance: z.int().nonnegative(),
  }).passthrough(),
}).passthrough();

export async function readLiveShiftEnvelope(signal?: AbortSignal) {
  try {
    const response = await requestStaffJson(publicEnvironment.apiBaseUrl + '/shifts/current', 'GET', undefined, signal);
    return currentShiftResponse.parse(response);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.code === 'SHIFT_NOT_OPEN') return null;
    throw error;
  }
}

export async function readLiveCurrentShift(signal?: AbortSignal) {
  return (await readLiveShiftEnvelope(signal))?.shift ?? null;
}

export function liveCurrentShiftOptions(generation: string) {
  return queryOptions({
    queryKey: shiftKeys.current(generation),
    queryFn: ({ signal }) => readLiveShiftEnvelope(signal),
    staleTime: 0,
    refetchInterval: 60_000,
  });
}
