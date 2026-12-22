'use client';

import { useState } from 'react';
import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useSingleFlightState } from '@/shared/hooks/use-single-flight';
import { rentalWriteErrorKey } from '../../api/room-bookings.queries';
import { useExtendRoomRental } from '../../hooks/use-room-rental-mutations';
import { formatInstantTime, initialExtensionTarget, stepExpectedCheckout } from '../../rental-view';
import type { RoomRental } from '../../schemas/room-rental.schema';
import { ChangeReasonField, DetailRows, FeedbackLine, useResultGate } from './rental-dialog-parts';

type ExtendRentalDialogProps = {
  rental: RoomRental | null;
  onClose: () => void;
  onDone: (rental: RoomRental) => void;
};

/**
 * BH10Extend "Gia hạn phòng" (480px): a new expected checkout in 30-minute steps. The server
 * checks opening hours and overlaps (R9, R10); errors stay in the message line (D9).
 */
export function ExtendRentalDialog({ rental, onClose, onDone }: ExtendRentalDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={rental !== null} onClose={onClose} size={480} centered title={t('roomBookings.rental.extend.title')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      {rental && <ExtendForm key={rental.id} rental={rental} onDone={onDone} />}
    </Modal>
  );
}

function ExtendForm({ rental, onDone }: { rental: RoomRental; onDone: (rental: RoomRental) => void }) {
  const { t } = useTranslation();
  const extend = useExtendRoomRental();
  const { run: singleFlight, busy } = useSingleFlightState();
  const gate = useResultGate(rental.id);
  const [target, setTarget] = useState(() => initialExtensionTarget(rental));
  const [reason, setReason] = useState('');
  // While the request runs the target is fixed: reset() would hide its result (error or success).
  const step = (steps: number) => {
    if (extend.isPending) return;
    extend.reset();
    setTarget((value) => stepExpectedCheckout(value, steps));
  };

  return (
    <Stack gap="md">
      <DetailRows rows={[
        [t('roomBookings.fields.room'), `${rental.room.code} · ${rental.room.name}`],
        [t('roomBookings.rental.fields.expectedCheckout'), formatInstantTime(rental.expectedCheckoutAt)],
      ]} />
      <Group justify="space-between" wrap="nowrap">
        <Stack gap={2}>
          <Text size="sm" c="dimmed" id="extend-new-end">{t('roomBookings.rental.extend.newEnd')}</Text>
          <Text size="lg" fw={600} aria-live="polite" aria-labelledby="extend-new-end">{formatInstantTime(target)}</Text>
        </Stack>
        <Group gap="xs">
          <Button variant="default" size="sm" disabled={extend.isPending} onClick={() => step(-1)}>{t('roomBookings.rental.extend.minus')}</Button>
          <Button variant="default" size="sm" disabled={extend.isPending} onClick={() => step(1)}>{t('roomBookings.rental.extend.plus')}</Button>
        </Group>
      </Group>
      <ChangeReasonField value={reason} onChange={setReason} disabled={extend.isPending} />
      <FeedbackLine message={extend.error ? t(rentalWriteErrorKey(extend.error)) : null} />
      <Button size="md" fullWidth loading={busy || extend.isPending} onClick={() => void singleFlight(() => extend.mutateAsync({ id: rental.id, expectedCheckoutAt: target, reason }).then(gate.guard(onDone), () => undefined))}>
        {t('roomBookings.rental.extend.confirm')}
      </Button>
    </Stack>
  );
}
