'use client';

import type { ReactNode } from 'react';
import { Group, Paper, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatLocalDate, formatTimeRange, vietnamDate, vietnamMinutes, formatTime } from '../../room-schedule';
import type { GuestBooking, OnlineBooking } from '../../schemas/room-booking.schema';
import { BookingStatusBadge } from '../booking-status-badge';
import classes from '../room-booking.module.css';

/** Guest booking card (Figma State/KH06Room): room, date, time, code, status, estimate. */
/** `HH:MM dd/mm/yyyy` of an instant in Vietnam time. */
function formatDateTime(instant: string) {
  const date = new Date(instant);
  return `${formatTime(vietnamMinutes(date))} ${formatLocalDate(vietnamDate(date))}`;
}

export function BookingCard({ booking, children }: { booking: GuestBooking | OnlineBooking; children?: ReactNode }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const rows: [string, string][] = [
    [t('roomBookings.fields.date'), formatLocalDate(vietnamDate(new Date(booking.expectedCheckinAt)))],
    [t('roomBookings.fields.time'), formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)],
    // Only the receipt carries an estimate; a lookup has no price (K6).
    ...('estimate' in booking ? [[t('roomBookings.fields.estimate'), formatMoney(booking.estimate.amount)] as [string, string]] : []),
    ...(booking.status === 'HELD' ? [[t('roomBookings.fields.cancelBy'), formatDateTime(booking.cancellationDeadlineAt)] as [string, string]] : []),
  ];
  return (
    <Paper withBorder radius="md" className={classes.card} component="article" aria-label={booking.bookingCode}>
      <Group justify="space-between" gap="xs">
        <Text size="sm" fw={600}>{booking.bookingCode}</Text>
        <BookingStatusBadge status={booking.status} />
      </Group>
      <div>
        <Text component="h2" fz="xl" fw={600}>{booking.roomName}</Text>
        <Text size="sm" c="dimmed">{booking.roomCode}</Text>
      </div>
      <dl className={classes.fields}>
        {rows.map(([label, value]) => <div key={label} className={classes.field}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {children}
    </Paper>
  );
}
