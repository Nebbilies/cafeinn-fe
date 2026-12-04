'use client';

import { useQuery } from '@tanstack/react-query';
import { roomBookingDetailQueryOptions, roomBookingListQueryOptions } from '../api/room-bookings.queries';
import type { RoomBookingListCriteria } from '../types/room-booking.types';

/** Staff booking list; criteria are part of the request and the query key (BH08Bookings). */
export function useRoomBookingList(criteria: RoomBookingListCriteria) {
  return useQuery(roomBookingListQueryOptions(criteria));
}

/** One booking for the staff detail and actions dialogs. */
export function useRoomBooking(id: number | null) {
  return useQuery({ ...roomBookingDetailQueryOptions(id ?? 0), enabled: id !== null });
}
