import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import {
  handoverPreviewOutput, shiftCloseOutput, shiftOutput,
  type CloseLiveShiftInput, type OpenLiveShiftInput,
} from '../schemas/shift-live.schema.ts';

const base = publicEnvironment.apiBaseUrl + '/shifts';

export async function readHandoverPreview(signal?: AbortSignal) {
  return handoverPreviewOutput.parse(await requestStaffJson(base + '/handover-preview', 'GET', undefined, signal));
}

export async function openLiveShift(input: OpenLiveShiftInput) {
  return shiftOutput.parse(await requestStaffJson(base + '/open', 'POST', input));
}

export async function closeLiveShift(shiftId: number, input: CloseLiveShiftInput) {
  const result = shiftCloseOutput.parse(await requestStaffJson(base + '/' + shiftId + '/close', 'POST', input));
  if (result.shift.id !== shiftId) throw new Error('Unexpected close result shift');
  return result;
}
