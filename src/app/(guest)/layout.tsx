import { CustomerTopBar } from '@/shared/ui/customer-top-bar';
import { GuestBookingProvider } from '@/features/event-bookings/components/guest-access';

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <CustomerTopBar />
      <GuestBookingProvider><main>{children}</main></GuestBookingProvider>
    </>
  );
}
