'use client';

import { useState } from 'react';
import { Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useRoomBooking } from '../../hooks/use-room-booking-list';
import { useCancelRoomBooking, useMarkRoomBookingNoShow } from '../../hooks/use-room-booking-mutations';
import { bookingDialogButtons } from '../../rental-view';
import { formatLocalDate, formatTimeRange, vietnamDate } from '../../room-schedule';
import type { RoomBooking } from '../../schemas/room-booking.schema';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { CancelBookingDialog } from '../cancel-booking-dialog';
import { CheckInDialog } from './check-in-dialog';
import { ActionButton } from './rental-dialog-parts';
import classes from '../room-booking.module.css';

export type BookingActionResult = 'cancelled' | 'noShow';

type BookingActionsDialogProps = {
  bookingId: number | null;
  onClose: () => void;
  /** Called after a successful action with the updated booking, so the page can show a toast. */
  onDone: (action: BookingActionResult, booking: RoomBooking) => void;
  /** Called after check-in with the new rental, so the page can show it in BH10. */
  onCheckedIn: (rental: RoomRental) => void;
};

/**
 * BH10 "Chi tiết lượt thuê" for a held booking: details, "Nhận phòng" (BL-057; disabled with the
 * server's reason when blocked), "Hủy đặt phòng" (with confirmation) and "Đánh dấu không đến".
 */
export function BookingActionsDialog({ bookingId, onClose, onDone, onCheckedIn }: BookingActionsDialogProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const query = useRoomBooking(bookingId);
  const cancel = useCancelRoomBooking();
  const noShow = useMarkRoomBookingNoShow();
  const [confirming, setConfirming] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  // The button that opened the last sub-dialog gets focus back when BH10 reopens.
  const [returnTo, setReturnTo] = useState<'checkIn' | 'cancel' | null>(null);
  const booking = bookingId !== null && query.data?.id === bookingId ? query.data : null;

  const close = () => {
    setConfirming(false);
    setCheckingIn(false);
    setReturnTo(null);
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
  const buttons = booking ? bookingDialogButtons(booking) : [];
  const checkIn = buttons.find((button) => button.id === 'checkIn');
  const can = (id: 'cancel' | 'markNoShow') => buttons.some((button) => button.id === id);

  const rows: [string, string][] = booking ? [
    [t('roomBookings.fields.room'), `${booking.room.code} · ${booking.room.name}`],
    [t('roomBookings.fields.date'), formatLocalDate(vietnamDate(new Date(booking.expectedCheckinAt)))],
    [t('roomBookings.fields.time'), formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)],
    [t('roomBookings.fields.booking'), booking.code],
    [t('roomBookings.fields.contact'), `${booking.contactName} · ${booking.phone}`],
    [t('roomBookings.fields.status'), t(`roomBookings.status.${booking.status}`)],
    [t('roomBookings.fields.rate'), t('roomBookings.fields.perHour', { amount: formatMoney(booking.hourlyRate) })],
    [t('roomBookings.fields.roomCharge'), formatMoney(booking.estimatedAmount)],
    [t('roomBookings.rental.fields.itemsAmount'), formatMoney(0)], // no order before check-in (BL-058)
  ] : [];

  return (
    <>
      <Modal opened={bookingId !== null && !confirming && !checkingIn} onClose={close} size={560} centered title={t('roomBookings.staff.actionsTitle')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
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
            {buttons.length === 0 && <Text size="sm" c="dimmed">{t('roomBookings.staff.noActions')}</Text>}
            <Group justify="flex-end" align="flex-start" gap="sm">
              {can('markNoShow') && (
                <Button variant="default" size="sm" loading={noShow.isPending} onClick={() => noShow.mutate(booking.id, { onSuccess: finish('noShow') })}>
                  {t('roomBookings.staff.markNoShow')}
                </Button>
              )}
              {can('cancel') && (
                <Button variant="default" size="sm" disabled={noShow.isPending} onClick={() => { cancel.reset(); setConfirming(true); setReturnTo('cancel'); }} data-autofocus={returnTo === 'cancel' || undefined}>
                  {t('roomBookings.cancel.action')}
                </Button>
              )}
              {checkIn && (
                <ActionButton
                  label={t('roomBookings.rental.buttons.checkIn')} reasonKey={checkIn.reasonKey} size="sm"
                  disabled={noShow.isPending} onClick={() => { setCheckingIn(true); setReturnTo('checkIn'); }}
                  data-autofocus={returnTo === 'checkIn' || undefined}
                />
              )}
              <Button variant="default" size="sm" onClick={close} data-autofocus>{t('roomBookings.close')}</Button>
            </Group>
          </Stack>
        )}
      </Modal>
      <CheckInDialog
        booking={checkingIn ? booking : null}
        onClose={() => setCheckingIn(false)}
        onDone={(rental) => { setCheckingIn(false); onCheckedIn(rental); }}
      />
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
