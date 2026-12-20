'use client';

import type { AvailabilityCriteria } from '../types/room-booking.types';
import { useQuery } from '@tanstack/react-query';
import { roomScheduleQueryOptions } from '../api/room-bookings.queries';

/** Staff schedule with booking codes, contacts and rental blocks (BH08). */
export function useRoomSchedule(criteria: AvailabilityCriteria) {
  return useQuery(roomScheduleQueryOptions(criteria));
}
