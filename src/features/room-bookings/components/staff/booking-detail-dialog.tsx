'use client';

import { Button, Group, Modal, Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { bookingStatusKey } from '../../rental-view';
import { formatLocalDate, formatTimeRange, vietnamDate } from '../../room-schedule';
import type { RoomBooking } from '../../schemas/room-booking.schema';
import classes from '../room-booking.module.css';

/** BH08Bookings detail dialog for bookings that are no longer held (read only). */
export function BookingDetailDialog({ booking, onClose }: { booking: RoomBooking | null; onClose: () => void }) {
  const { t } = useTranslation();
  const rows: [string, string][] = booking ? [
    [t('roomBookings.fields.booking'), booking.bookingCode],
    [t('roomBookings.fields.guest'), [booking.contactName, booking.phone, booking.email].filter(Boolean).join(' · ')],
    [t('roomBookings.fields.guestCount'), t('roomBookings.guests', { count: booking.guestCount })],
    [t('roomBookings.fields.room'), `${booking.roomCode} · ${booking.roomName}`],
    [t('roomBookings.fields.date'), formatLocalDate(vietnamDate(new Date(booking.expectedCheckinAt)))],
    [t('roomBookings.fields.time'), formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)],
    [t('roomBookings.fields.channel'), t(`roomBookings.channel.${booking.channel}`)],
    [t('roomBookings.fields.status'), t(bookingStatusKey(booking))],
  ] : [];
  return (
    <Modal opened={booking !== null} onClose={onClose} size={640} centered title={t('roomBookings.list.detailTitle')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      <Stack gap="lg">
        <dl className={classes.detailList}>
          {rows.map(([label, value]) => <div key={label} className={classes.detailRow}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <Group justify="flex-end">
          <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('roomBookings.close')}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
