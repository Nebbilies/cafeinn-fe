'use client';

import { useQuery } from '@tanstack/react-query';
import { roomAvailabilityQueryOptions } from '../api/room-bookings.queries';

/** Guest availability for one date and guest count (KH07, KH08). */
export function useRoomAvailability(date: string, guestCount: number) {
  return useQuery(roomAvailabilityQueryOptions(date, guestCount));
}
