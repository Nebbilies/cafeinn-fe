import type { Metadata } from 'next';
import { liveShiftsEnabled } from '@/shared/config/env';
import { ShiftPage } from '@/features/shifts/components/shift-page';
import { LiveShiftPage } from '@/features/shifts/components/live-shift-page';
import { readShiftReturn } from '@/features/shifts/shift-navigation';

export const metadata: Metadata = { title: 'Ca làm việc' };

export default async function ShiftsRoute({ searchParams }: { searchParams: Promise<{ source?: string; returnTo?: string | string[] }> }) {
  const { source, returnTo } = await searchParams;
  return liveShiftsEnabled && source !== 'fixture' ? <LiveShiftPage returnTo={readShiftReturn(returnTo)} /> : <ShiftPage />;
}
