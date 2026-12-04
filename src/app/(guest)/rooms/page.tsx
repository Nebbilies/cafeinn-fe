import { Suspense } from 'react';
import { GuestRoomsPage } from '@/features/room-bookings/components/guest/guest-rooms-page';

export default function RoomsRoute() {
  return <Suspense><GuestRoomsPage /></Suspense>;
}
