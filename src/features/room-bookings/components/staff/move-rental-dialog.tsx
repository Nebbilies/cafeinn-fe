'use client';

import { useState } from 'react';
import { Button, Group, Loader, Modal, Select, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useSingleFlightState } from '@/shared/hooks/use-single-flight';
import { rentalWriteErrorKey, roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useMoveOptions } from '../../hooks/use-room-rental';
import { useMoveRoomRental } from '../../hooks/use-room-rental-mutations';
import { moveReasonKey } from '../../rental-view';
import type { MoveResult, RoomRental } from '../../schemas/room-rental.schema';
import { ChangeReasonField, DetailRows, FeedbackLine, ShiftClosedAction, useResultGate } from './rental-dialog-parts';

type MoveRentalDialogProps = {
  rental: RoomRental | null;
  onClose: () => void;
  onDone: (result: MoveResult) => void;
};

/**
 * D3 "Chuyển phòng" (480px, BH10Extend pattern). Targets and the current charge come from the
 * server and are fetched only while the dialog is open; the rate does not change (R12).
 */
export function MoveRentalDialog({ rental, onClose, onDone }: MoveRentalDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={rental !== null} onClose={onClose} size={480} centered title={t('roomBookings.rental.move.title')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      {rental && <MoveForm key={rental.id} rental={rental} onDone={onDone} />}
    </Modal>
  );
}

function MoveForm({ rental, onDone }: { rental: RoomRental; onDone: (result: MoveResult) => void }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const options = useMoveOptions(rental.id, true);
  const move = useMoveRoomRental();
  const { run: singleFlight, busy } = useSingleFlightState();
  const gate = useResultGate(rental.id);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  if (options.isError) {
    return (
      <Stack gap="md" align="flex-start">
        <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(roomBookingErrorKey(options.error))}</Text>
        <Button variant="default" size="sm" onClick={() => options.refetch()}>{t('roomBookings.grid.retry')}</Button>
      </Stack>
    );
  }
  if (!options.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('roomBookings.loading')} /></Group>;

  const rooms = options.data.rooms;
  const data = rooms.map((room) => ({
    value: String(room.id),
    disabled: !room.available,
    label: room.available
      ? t('roomBookings.rental.move.option', { code: room.code, name: room.name, capacity: room.capacity })
      : t('roomBookings.rental.move.unavailableOption', { code: room.code, name: room.name, reason: room.reason ? t(moveReasonKey(room.reason)) : '' }),
  }));
  const anyAvailable = rooms.some((room) => room.available);

  return (
    <Stack gap="md">
      <DetailRows rows={[
        [t('roomBookings.rental.move.currentRoom'), `${rental.room.code} · ${rental.room.name}`],
        [t('roomBookings.rental.move.currentCharge'), formatMoney(options.data.currentCharge)],
      ]} />
      <Select
        size="md" label={t('roomBookings.rental.move.newRoom')} placeholder={t('roomBookings.rental.move.pick')} withAsterisk
        data={data} value={roomId} onChange={(value) => { if (move.isPending) return; move.reset(); setRoomId(value); }} searchable nothingFoundMessage={t('roomBookings.rental.move.noTargets')}
        disabled={!anyAvailable || move.isPending} data-autofocus
      />
      {!anyAvailable && <Text size="sm" c="dimmed">{t('roomBookings.rental.move.noTargets')}</Text>}
      <ChangeReasonField value={reason} onChange={setReason} disabled={move.isPending} />
      <FeedbackLine
        message={move.error ? t(rentalWriteErrorKey(move.error)) : null}
        action={<ShiftClosedAction error={move.error} />}
      />
      <Button size="md" fullWidth loading={busy || move.isPending} disabled={roomId === null}
        onClick={() => roomId && void singleFlight(() => move.mutateAsync({ id: rental.id, roomId: Number(roomId), reason }).then(gate.guard(onDone), () => undefined))}>
        {t('roomBookings.rental.move.confirm')}
      </Button>
    </Stack>
  );
}
