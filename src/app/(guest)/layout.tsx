import { CustomerTopBar } from '@/shared/ui/customer-top-bar';
import { GuestBookingProvider } from '@/features/event-bookings/components/guest-access';
import classes from './guest-layout.module.css';

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={classes.shell}>
      <CustomerTopBar />
      <GuestBookingProvider><main className={classes.main}>{children}</main></GuestBookingProvider>
    </div>
  );
}
