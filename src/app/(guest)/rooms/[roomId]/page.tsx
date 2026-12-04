import { Suspense } from 'react';
import { GuestRoomBookingPage } from '@/features/room-bookings/components/guest/guest-room-booking-page';

export default async function RoomBookingRoute({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <Suspense><GuestRoomBookingPage roomId={roomId} /></Suspense>;
}
