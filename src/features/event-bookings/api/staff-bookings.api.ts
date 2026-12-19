import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { ApiError } from '../../../shared/api/api-error.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import * as dto from '../schemas/booking.schema.ts';

export function staffBookingActions(programId: number, expectedSessionId: string | undefined) {
  const path = publicEnvironment.apiBaseUrl + '/programs/' + programId + '/bookings';
  const post = (suffix: string, input: unknown, signal?: AbortSignal) => requestStaffJson(path + suffix, 'POST', input, signal);
  function write(suffix: string, input: object) {
    if (!expectedSessionId) throw new ApiError(0, 'STAFF_SESSION_CHECK');
    return post(suffix, { ...input, expectedSessionId });
  }
  return {
    create: async (input: dto.StaffIntent) => dto.staffReceipt.parse(await write('', input)),
    list: async (search: dto.StaffSearch, page: number, pageSize: number, signal: AbortSignal) =>
      dto.staffPage.parse(await post('/lookup', { search, page, pageSize }, signal)),
    cancel: async (bookingCode: string, reason: string) => dto.booking.parse(await write('/cancel', { bookingCode, reason })),
    resend: async (bookingCode: string) => dto.delivery.parse(await write('/resend', { bookingCode })),
  };
}
