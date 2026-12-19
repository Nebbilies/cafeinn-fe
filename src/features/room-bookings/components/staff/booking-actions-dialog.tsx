'use client';

import { useState } from 'react';
import { Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import { roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useRoomBooking } from '../../hooks/use-room-booking-list';
import { useCancelRoomBooking, useMarkRoomBookingNoShow } from '../../hooks/use-room-booking-mutations';
import { liveRoomsEnabled } from '@/shared/config/env';
import { bookingDialogButtons, withoutRentalControls, type BookingButtonId } from '../../rental-view';
import { formatLocalDate, formatTimeRange, vietnamDate } from '../../room-schedule';
import type { RoomBooking } from '../../schemas/room-booking.schema';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { CancelBookingDialog } from '../cancel-booking-dialog';
import { CheckInDialog } from './check-in-dialog';
import { DetailRows, DialogActions, DialogRoomTitle } from './rental-dialog-parts';

export type BookingActionResult = 'cancelled' | 'noShow';

const actionLabels: Record<BookingButtonId, string> = {
  checkIn: 'roomBookings.rental.buttons.checkIn',
  cancel: 'roomBookings.cancel.action',
  markNoShow: 'roomBookings.staff.markNoShow',
};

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
  const singleFlight = useSingleFlight();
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
  const buttons = booking ? withoutRentalControls(bookingDialogButtons(booking), liveRoomsEnabled) : [];
  const press = (id: BookingButtonId) => {
    if (!booking) return;
    if (id === 'checkIn') { setCheckingIn(true); setReturnTo('checkIn'); }
    else if (id === 'cancel') { cancel.reset(); setConfirming(true); setReturnTo('cancel'); }
    else void singleFlight(() => noShow.mutateAsync(booking.id).then(finish('noShow'), () => undefined));
  };

  const rows: [string, string][] = booking ? [
    [t('roomBookings.fields.date'), formatLocalDate(vietnamDate(new Date(booking.expectedCheckinAt)))],
    [t('roomBookings.fields.time'), formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)],
    [t('roomBookings.fields.booking'), booking.bookingCode],
    [t('roomBookings.fields.contact'), `${booking.contactName} · ${booking.phone}`],
    [t('roomBookings.fields.status'), t(`roomBookings.status.${booking.status}`)],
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
          <Stack gap="md">
            <DialogRoomTitle room={{ code: booking.roomCode, name: booking.roomName }} />
            <DetailRows rows={rows} />
            {noShow.error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(roomBookingErrorKey(noShow.error))}</Text>}
            {liveRoomsEnabled && booking.status === 'HELD' && <Text size="sm" c="dimmed">{t('roomBookings.staff.checkInUnavailable')}</Text>}
            {buttons.length === 0 && <Text size="sm" c="dimmed">{t('roomBookings.staff.noActions')}</Text>}
            <DialogActions
              actions={buttons.map((button) => ({
                id: button.id,
                label: t(actionLabels[button.id]),
                reasonKey: button.reasonKey,
                onClick: () => press(button.id),
                buttonProps: {
                  variant: button.id === 'checkIn' ? 'filled' : 'default',
                  loading: button.id === 'markNoShow' && noShow.isPending,
                  disabled: button.id !== 'markNoShow' && noShow.isPending,
                  'data-autofocus': button.id === returnTo || undefined,
                },
              }))}
              closeButton={<Button variant="default" size="sm" onClick={close} data-autofocus>{t('roomBookings.close')}</Button>}
            />
          </Stack>
        )}
      </Modal>
      <CheckInDialog
        booking={checkingIn ? booking : null}
        onClose={() => setCheckingIn(false)}
        onDone={(rental) => { setCheckingIn(false); onCheckedIn(rental); }}
      />
      <CancelBookingDialog
        key={`${booking?.id ?? 0}:${confirming}`}
        bookingCode={confirming && booking ? booking.bookingCode : null}
        submitting={cancel.isPending}
        error={cancel.error ? t(roomBookingErrorKey(cancel.error)) : null}
        withReason
        onClose={() => setConfirming(false)}
        onConfirm={(reason) => booking ? cancel.mutateAsync({ id: booking.id, reason }).then(finish('cancelled'), () => undefined) : undefined}
      />
    </>
  );
}
