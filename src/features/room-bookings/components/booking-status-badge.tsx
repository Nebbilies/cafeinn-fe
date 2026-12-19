'use client';

import { Badge } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { RoomBookingStatus } from '../schemas/room-booking.schema';

const tones = {
  HELD: 'info',
  CHECKED_IN: 'success',
  CANCELLED: 'neutral',
  NO_SHOW: 'warning',
} satisfies Record<RoomBookingStatus, string>;

export function BookingStatusBadge({ status, label }: { status: RoomBookingStatus; label?: string }) {
  const { t } = useTranslation();
  return <Badge variant="light" color={tones[status]} size="sm" tt="none">{label ?? t(`roomBookings.status.${status}`)}</Badge>;
}
