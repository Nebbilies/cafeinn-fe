import { Suspense } from 'react';
import { RoomSchedulePage } from '@/features/room-bookings/components/staff/room-schedule-page';

export default function StudyRoomBookingsRoute() {
  // The schedule reads `?rental` (useSearchParams), which needs a Suspense boundary.
  return <Suspense><RoomSchedulePage /></Suspense>;
}
