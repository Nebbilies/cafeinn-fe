import { CustomerTopBar } from '@/shared/ui/customer-top-bar';

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <CustomerTopBar />
      <main>{children}</main>
    </>
  );
}
