import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import { shiftCashMovementOutput, type DrawerInput } from '../schemas/shift-live.schema.ts';

export async function recordDrawerMovement(input: DrawerInput) {
  const result = shiftCashMovementOutput.parse(await requestStaffJson(
    publicEnvironment.apiBaseUrl + '/shifts/current/cash-movements', 'POST', input,
  ));
  if (result.shiftId !== input.shiftId || result.kind !== input.kind || result.amount !== input.amount ||
    result.reason !== input.reason) throw new Error('Unexpected drawer movement result');
  return result;
}
