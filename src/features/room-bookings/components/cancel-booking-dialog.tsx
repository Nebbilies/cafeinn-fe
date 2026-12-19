'use client';

import { useState } from 'react';
import { Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import { cancelDialogInitialFocus, cancelReasonOf, maxCancelReasonLength, quickCancelReasonKeys } from '../booking-cancel';
import classes from './room-booking.module.css';

type CancelBookingDialogProps = {
  bookingCode: string | null;
  submitting: boolean;
  error: string | null;
  /** Staff cancellations carry a mandatory reason (B7); the guest's own cancellation has none. */
  withReason?: boolean;
  onClose: () => void;
  /** Resolves when the request has finished; the next click is ignored until then. */
  onConfirm: (reason: string) => Promise<unknown> | void;
};

/** "Hủy đặt phòng?" confirmation (KH06RoomCancel 8686:4570, Room · Confirm cancel 9078:1063). */
export function CancelBookingDialog({ bookingCode, submitting, error, withReason = false, onClose, onConfirm }: CancelBookingDialogProps) {
  const { t } = useTranslation();
  const singleFlight = useSingleFlight();
  const [reason, setReason] = useState('');
  const valid = cancelReasonOf(reason);
  const confirm = () => {
    if (withReason && valid === null) return;
    void singleFlight(async () => { await onConfirm(valid ?? ''); });
  };
  return (
    <Modal opened={bookingCode !== null} onClose={onClose} size={440} centered title={t('roomBookings.cancel.title')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      <Stack gap="md">
        <dl className={classes.fields}>
          <div className={classes.field}><dt>{t('roomBookings.fields.booking')}</dt><dd>{bookingCode}</dd></div>
        </dl>
        {withReason && (
          <Stack gap="xs">
            <TextInput
              size="md" label={t('roomBookings.cancel.reason')} withAsterisk value={reason} maxLength={maxCancelReasonLength}
              onChange={(event) => setReason(event.currentTarget.value)} data-autofocus={cancelDialogInitialFocus(withReason) === 'reason' ? true : undefined}
            />
            <Group gap="xs">
              {quickCancelReasonKeys.map((key) => (
                <Button key={key} variant="default" size="compact-xs" onClick={() => setReason(t(`roomBookings.cancel.quickReasons.${key}`))}>
                  {t(`roomBookings.cancel.quickReasons.${key}`)}
                </Button>
              ))}
            </Group>
          </Stack>
        )}
        {error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{error}</Text>}
        <Group>
          <Button size="md" miw={220} loading={submitting} disabled={withReason && valid === null} onClick={confirm}>{t('roomBookings.cancel.confirm')}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
