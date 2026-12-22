import { z } from 'zod';
import { ApiError } from '../../../shared/api/api-error.ts';
import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';

const currentShiftResponse = z.object({
  shift: z.object({
    id: z.int().positive(),
    openedAt: z.iso.datetime(),
    openingBalance: z.int().nonnegative(),
  }),
});

export async function readLiveCurrentShift(signal?: AbortSignal) {
  try {
    const response = await requestStaffJson(publicEnvironment.apiBaseUrl + '/shifts/current', 'GET', undefined, signal);
    return currentShiftResponse.parse(response).shift;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.code === 'SHIFT_NOT_OPEN') return null;
    throw error;
  }
}
