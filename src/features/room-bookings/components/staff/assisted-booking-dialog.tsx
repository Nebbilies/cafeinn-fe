'use client';

import type { ReactNode } from 'react';
import { Modal, Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { BookingContactForm, type BookingContact } from '../booking-contact-form';
import { BookingSlotSummary, type BookingSlot } from '../booking-slot-summary';

type AssistedBookingDialogProps = {
  slot: BookingSlot | null;
  guestCount: number;
  submitting: boolean;
  error: string | null;
  /** What resolves the error, shown next to it (the shift action of D22 for a walk-in). */
  errorAction?: ReactNode;
  /** Walk-in check-in from the current cell (D2): same form without email, check-in on submit. */
  walkIn?: boolean;
  onClose: () => void;
  onSubmit: (contact: BookingContact) => void;
};

/** BH09 "Đặt phòng hộ": staff book for a walk-in or phone guest; email is optional, no OTP. */
export function AssistedBookingDialog({ slot, guestCount, submitting, error, errorAction, walkIn = false, onClose, onSubmit }: AssistedBookingDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={slot !== null} onClose={onClose} size={560} centered title={walkIn ? t('roomBookings.rental.walkIn.title') : t('roomBookings.staff.assistedTitle')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      {slot && (
        <Stack gap="lg">
          <BookingSlotSummary slot={slot} />
          <BookingContactForm
            key={`${slot.room.id}:${slot.start}:${walkIn}`}
            channel="STAFF_ASSISTED"
            initialValues={{ contactName: '', phone: '', email: '', guestCount: Math.min(guestCount, slot.room.capacity) }}
            maxGuests={slot.room.capacity}
            submitLabel={walkIn ? t('roomBookings.rental.walkIn.submit') : t('roomBookings.staff.confirmBooking')}
            walkIn={walkIn}
            submitting={submitting}
            error={error}
            errorAction={errorAction}
            onSubmit={(contact) => onSubmit(contact)}
          />
        </Stack>
      )}
    </Modal>
  );
}
