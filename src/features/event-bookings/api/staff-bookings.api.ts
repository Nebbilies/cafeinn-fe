import { requestStaffJson } from '../../../shared/api/http-client.ts';
import { publicEnvironment } from '../../../shared/config/env.ts';
import * as dto from '../schemas/booking.schema.ts';

export function staffBookingActions(programId: number) {
  const path = publicEnvironment.apiBaseUrl + '/programs/' + programId + '/bookings';
  const post = (suffix: string, input: unknown, signal?: AbortSignal) => requestStaffJson(path + suffix, 'POST', input, signal);
  return {
    create: async (input: dto.StaffIntent) => dto.staffReceipt.parse(await post('', input)),
    list: async (search: dto.StaffSearch, page: number, pageSize: number, signal: AbortSignal) =>
      dto.staffPage.parse(await post('/lookup', { search, page, pageSize }, signal)),
    cancel: async (bookingCode: string, reason: string) => dto.booking.parse(await post('/cancel', { bookingCode, reason })),
    resend: async (bookingCode: string) => dto.delivery.parse(await post('/resend', { bookingCode })),
  };
}
