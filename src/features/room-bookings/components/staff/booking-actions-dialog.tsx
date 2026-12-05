'use client';

import { useState } from 'react';
import { Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useRoomBooking } from '../../hooks/use-room-booking-list';
import { useCancelRoomBooking, useMarkRoomBookingNoShow } from '../../hooks/use-room-booking-mutations';
import { formatLocalDate, formatTimeRange, vietnamDate } from '../../room-schedule';
import type { BookingAction, RoomBooking } from '../../schemas/room-booking.schema';
import { CancelBookingDialog } from '../cancel-booking-dialog';
import classes from '../room-booking.module.css';

export type BookingActionResult = 'cancelled' | 'noShow';

type BookingActionsDialogProps = {
  bookingId: number | null;
  onClose: () => void;
  /** Called after a successful action with the updated booking, so the page can show a toast. */
  onDone: (action: BookingActionResult, booking: RoomBooking) => void;
};

/**
 * BH10 "Chi tiết lượt thuê" for a held booking: details, "Hủy đặt phòng" (with confirmation) and
 * "Đánh dấu không đến". Check-in and item charges belong to BL-057 and are not shown.
 */
export function BookingActionsDialog({ bookingId, onClose, onDone }: BookingActionsDialogProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const query = useRoomBooking(bookingId);
  const cancel = useCancelRoomBooking();
  const noShow = useMarkRoomBookingNoShow();
  const [confirming, setConfirming] = useState(false);
  const booking = bookingId !== null && query.data?.id === bookingId ? query.data : null;

  const close = () => {
    setConfirming(false);
    cancel.reset();
    noShow.reset();
    onClose();
  };
  const finish = (action: BookingActionResult) => (updated: RoomBooking) => {
    setConfirming(false);
    cancel.reset();
    noShow.reset();
    onDone(action, updated);
  };
  const can = (action: BookingAction) => booking?.allowedActions.includes(action) ?? false;

  const rows: [string, string][] = booking ? [
    [t('roomBookings.fields.room'), `${booking.room.code} · ${booking.room.name}`],
    [t('roomBookings.fields.date'), formatLocalDate(vietnamDate(new Date(booking.expectedCheckinAt)))],
    [t('roomBookings.fields.time'), formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)],
    [t('roomBookings.fields.booking'), booking.code],
    [t('roomBookings.fields.contact'), `${booking.contactName} · ${booking.phone}`],
    [t('roomBookings.fields.status'), t(`roomBookings.status.${booking.status}`)],
    [t('roomBookings.fields.rate'), t('roomBookings.fields.perHour', { amount: formatMoney(booking.hourlyRate) })],
    [t('roomBookings.fields.roomCharge'), formatMoney(booking.estimatedAmount)],
  ] : [];

  return (
    <>
      <Modal opened={bookingId !== null && !confirming} onClose={close} size={560} centered title={t('roomBookings.staff.actionsTitle')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
        {query.isError ? (
          <Stack gap="md" align="flex-start">
            <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(roomBookingErrorKey(query.error))}</Text>
            <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('roomBookings.grid.retry')}</Button>
          </Stack>
        ) : !booking ? (
          <Group justify="center" py="xl"><Loader size="sm" aria-label={t('roomBookings.loading')} /></Group>
        ) : (
          <Stack gap="lg">
            <dl className={classes.detailList}>
              {rows.map(([label, value]) => <div key={label} className={classes.detailRow}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            {noShow.error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(roomBookingErrorKey(noShow.error))}</Text>}
            {!can('CANCEL') && !can('MARK_NO_SHOW') && <Text size="sm" c="dimmed">{t('roomBookings.staff.noActions')}</Text>}
            <Group justify="flex-end" gap="sm">
              {can('MARK_NO_SHOW') && (
                <Button variant="default" size="sm" loading={noShow.isPending} onClick={() => noShow.mutate(booking.id, { onSuccess: finish('noShow') })}>
                  {t('roomBookings.staff.markNoShow')}
                </Button>
              )}
              {can('CANCEL') && (
                <Button variant="default" size="sm" disabled={noShow.isPending} onClick={() => { cancel.reset(); setConfirming(true); }}>
                  {t('roomBookings.cancel.action')}
                </Button>
              )}
              <Button variant="default" size="sm" onClick={close} data-autofocus>{t('roomBookings.close')}</Button>
            </Group>
          </Stack>
        )}
      </Modal>
      <CancelBookingDialog
        bookingCode={confirming && booking ? booking.code : null}
        submitting={cancel.isPending}
        error={cancel.error ? t(roomBookingErrorKey(cancel.error)) : null}
        onClose={() => setConfirming(false)}
        onConfirm={() => booking && cancel.mutate(booking.id, { onSuccess: finish('cancelled') })}
      />
    </>
  );
}
