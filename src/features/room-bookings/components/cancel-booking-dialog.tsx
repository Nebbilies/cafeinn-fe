'use client';

import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import classes from './room-booking.module.css';

type CancelBookingDialogProps = {
  bookingCode: string | null;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
};

/** "Hủy đặt phòng?" confirmation (KH06RoomCancel 8686:4570, Room · Confirm cancel 9078:1063). */
export function CancelBookingDialog({ bookingCode, submitting, error, onClose, onConfirm }: CancelBookingDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={bookingCode !== null} onClose={onClose} size={440} centered title={t('roomBookings.cancel.title')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      <Stack gap="md">
        <dl className={classes.fields}>
          <div className={classes.field}><dt>{t('roomBookings.fields.booking')}</dt><dd>{bookingCode}</dd></div>
        </dl>
        {error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{error}</Text>}
        <Group>
          <Button size="md" miw={220} loading={submitting} onClick={onConfirm} data-autofocus>{t('roomBookings.cancel.confirm')}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
