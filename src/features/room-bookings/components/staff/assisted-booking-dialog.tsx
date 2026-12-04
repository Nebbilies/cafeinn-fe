'use client';

import { Modal, Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { BookingContactForm, type BookingContact } from '../booking-contact-form';
import { BookingSlotSummary, type BookingSlot } from '../booking-slot-summary';

type AssistedBookingDialogProps = {
  slot: BookingSlot | null;
  guestCount: number;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (contact: BookingContact) => void;
};

/** BH09 "Đặt phòng hộ": staff book for a walk-in or phone guest; email is optional, no OTP. */
export function AssistedBookingDialog({ slot, guestCount, submitting, error, onClose, onSubmit }: AssistedBookingDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={slot !== null} onClose={onClose} size={560} centered title={t('roomBookings.staff.assistedTitle')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      {slot && (
        <Stack gap="lg">
          <BookingSlotSummary slot={slot} />
          <BookingContactForm
            key={`${slot.room.id}:${slot.start}`}
            channel="STAFF_ASSISTED"
            initialValues={{ contactName: '', phone: '', email: '', guestCount: Math.min(guestCount, slot.room.capacity) }}
            maxGuests={slot.room.capacity}
            submitLabel={t('roomBookings.staff.confirmBooking')}
            submitting={submitting}
            error={error}
            onSubmit={(contact) => onSubmit(contact)}
          />
        </Stack>
      )}
    </Modal>
  );
}
