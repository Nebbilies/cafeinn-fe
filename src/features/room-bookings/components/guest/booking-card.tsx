'use client';

import type { ReactNode } from 'react';
import { Paper, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { formatLocalDate, formatTimeRange, vietnamDate } from '../../room-schedule';
import type { GuestBooking } from '../../schemas/room-booking.schema';
import classes from '../room-booking.module.css';

/** Guest booking card (Figma State/KH06Room): room, date, time, code, status, estimate. */
export function BookingCard({ booking, children }: { booking: GuestBooking; children?: ReactNode }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const rows: [string, string][] = [
    [t('roomBookings.fields.date'), formatLocalDate(vietnamDate(new Date(booking.expectedCheckinAt)))],
    [t('roomBookings.fields.time'), formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)],
    [t('roomBookings.fields.code'), booking.code],
    [t('roomBookings.fields.status'), t(`roomBookings.status.${booking.status}`)],
    [t('roomBookings.fields.estimate'), formatMoney(booking.estimatedAmount)],
  ];
  return (
    <Paper withBorder radius="md" className={classes.card} component="article" aria-label={booking.code}>
      <Text component="h2" fz="xl" fw={600}>{booking.room.code} · {booking.room.name}</Text>
      <dl className={classes.fields}>
        {rows.map(([label, value]) => <div key={label} className={classes.field}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {children}
    </Paper>
  );
}
