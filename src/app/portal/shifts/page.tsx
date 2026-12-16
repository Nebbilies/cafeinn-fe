import type { Metadata } from 'next';
import { ShiftPage } from '@/features/shifts/components/shift-page';

export const metadata: Metadata = { title: 'Ca làm việc' };

export default function ShiftsRoute() {
  return <ShiftPage />;
}
