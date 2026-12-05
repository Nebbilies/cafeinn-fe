'use client';

import { useQuery } from '@tanstack/react-query';
import { roomScheduleQueryOptions } from '../api/room-bookings.queries';

/** Staff schedule with booking codes, contacts and rental blocks (BH08). */
export function useRoomSchedule(date: string, guestCount: number) {
  return useQuery(roomScheduleQueryOptions(date, guestCount));
}
