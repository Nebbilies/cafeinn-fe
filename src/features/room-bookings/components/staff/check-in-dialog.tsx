'use client';

import { useState } from 'react';
import { Button, Modal, NumberInput, Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useCheckInRoomBooking } from '../../hooks/use-room-rental-mutations';
import { formatTimeRange } from '../../room-schedule';
import type { RoomBooking } from '../../schemas/room-booking.schema';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { DetailRows, FeedbackLine } from './rental-dialog-parts';

type CheckInDialogProps = {
  booking: RoomBooking | null;
  onClose: () => void;
  onDone: (rental: RoomRental) => void;
};

/**
 * D1 "Nhận phòng" (480px, BH10Extend pattern): the actual guest count, then check-in. The room
 * capacity and the locked rate are checked and fixed by the server (R1, R2).
 */
export function CheckInDialog({ booking, onClose, onDone }: CheckInDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={booking !== null} onClose={onClose} size={480} centered title={t('roomBookings.rental.checkIn.title')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      {booking && <CheckInForm key={booking.id} booking={booking} onDone={onDone} />}
    </Modal>
  );
}

function CheckInForm({ booking, onDone }: { booking: RoomBooking; onDone: (rental: RoomRental) => void }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const checkIn = useCheckInRoomBooking();
  const [guestCount, setGuestCount] = useState<number | string>(booking.guestCount);
  const valid = typeof guestCount === 'number' && Number.isInteger(guestCount) && guestCount >= 1;

  return (
    <Stack gap="md">
      <DetailRows rows={[
        [t('roomBookings.fields.room'), `${booking.room.code} · ${booking.room.name}`],
        [t('roomBookings.fields.booking'), `${booking.code} · ${formatTimeRange(booking.expectedCheckinAt, booking.expectedCheckoutAt)}`],
        [t('roomBookings.fields.rate'), t('roomBookings.fields.perHour', { amount: formatMoney(booking.hourlyRate) })],
      ]} />
      <NumberInput
        size="md" label={t('roomBookings.rental.checkIn.guestCount')} withAsterisk min={1} allowDecimal={false} allowNegative={false}
        value={guestCount} onChange={setGuestCount} error={valid ? undefined : t('roomBookings.rental.checkIn.guestCountInvalid')} data-autofocus
      />
      <FeedbackLine message={checkIn.error ? t(roomBookingErrorKey(checkIn.error)) : null} />
      <Button size="md" fullWidth loading={checkIn.isPending} disabled={!valid}
        onClick={() => valid && checkIn.mutate({ bookingId: booking.id, guestCount }, { onSuccess: onDone })}>
        {t('roomBookings.rental.checkIn.confirm')}
      </Button>
    </Stack>
  );
}
