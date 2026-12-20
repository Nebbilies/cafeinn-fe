'use client';

import type { AvailabilityCriteria } from '../types/room-booking.types';
import { useQuery } from '@tanstack/react-query';
import { roomAvailabilityQueryOptions, roomSlotQueryOptions } from '../api/room-bookings.queries';

/** Guest availability for one date and guest count (KH07, KH08). */
export function useRoomAvailability(criteria: AvailabilityCriteria) {
  return useQuery(roomAvailabilityQueryOptions(criteria));
}

export function useRoomSlot(criteria: Parameters<typeof roomSlotQueryOptions>[0]) {
  return useQuery(roomSlotQueryOptions(criteria));
}
