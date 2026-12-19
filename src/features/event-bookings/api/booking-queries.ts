import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { publicProgramsKey } from '@/features/public-events/api/public-programs.queries';
import { ApiError } from '@/shared/api/api-error';
import { getTerms } from './public-bookings.api';

export const guestBookingKey = ['guest-event-bookings'] as const;
export const staffBookingKey = ['private', 'event-bookings'] as const;
export function termsOptions(programId: number) {
  return queryOptions({
    queryKey: ['event-booking-terms', programId], queryFn: ({ signal }) => getTerms(programId, signal),
    staleTime: 0, gcTime: 0, retry: false,
  });
}
export function refreshBookings(client: QueryClient) {
  for (const queryKey of [publicProgramsKey, guestBookingKey, staffBookingKey]) void client.invalidateQueries({ queryKey });
}
export class GuestAccessChangedAfterRequest extends ApiError {
  constructor() { super(401, 'BOOKING_ACCESS_REQUIRED'); }
}

export function ambiguousWrite(error: unknown) {
  return error instanceof GuestAccessChangedAfterRequest || !(error instanceof ApiError) || error.status >= 500 || error.status === 408;
}
