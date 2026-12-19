import type { RoomBooking, RoomBookingPage } from './schemas/room-booking.schema.ts';
import type { RoomBookingListCriteria } from './types/room-booking.types.ts';
import { normalizeSearchText } from '../../shared/utils/list-query.ts';
import { normalizePhone } from './schemas/room-booking.schema.ts';

export const bookingCode = (id: number) => `DP${String(id).padStart(3, '0')}`;

export const emptyRoomBookingCriteria: RoomBookingListCriteria = {
  page: 1, pageSize: 10, search: '', status: null, roomId: null, sort: 'start-desc',
};

function matchesSearch(booking: RoomBooking, query: string) {
  if (!query) return true;
  const digits = normalizePhone(query);
  const text = normalizeSearchText([booking.bookingCode, booking.roomCode, booking.roomName, booking.contactName].join(' '));
  return text.includes(normalizeSearchText(query)) || (/^\d{3,}$/.test(digits) && normalizePhone(booking.phone).includes(digits));
}

/** Search, filter, sort and paginate staff bookings as the list endpoint would. */
export function queryRoomBookings(bookings: readonly RoomBooking[], criteria: RoomBookingListCriteria): RoomBookingPage {
  const query = criteria.search.trim();
  const filtered = bookings.filter((booking) => (
    (!criteria.status || booking.status === criteria.status)
    && (criteria.roomId === null || booking.roomId === criteria.roomId)
    && matchesSearch(booking, query)
  ));
  const direction = criteria.sort.endsWith('-desc') ? -1 : 1;
  const sorted = filtered.sort((a, b) => direction * (criteria.sort.startsWith('code')
    ? a.id - b.id
    : Date.parse(a.expectedCheckinAt) - Date.parse(b.expectedCheckinAt) || a.id - b.id));
  // As on the backend: a page past the end is empty and keeps the requested number, with the filtered totals.
  const offset = (criteria.page - 1) * criteria.pageSize;
  return {
    items: sorted.slice(offset, offset + criteria.pageSize),
    pagination: { page: criteria.page, pageSize: criteria.pageSize, totalItems: sorted.length, totalPages: Math.ceil(sorted.length / criteria.pageSize) },
  };
}
