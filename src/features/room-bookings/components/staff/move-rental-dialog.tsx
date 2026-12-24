'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Group, Loader, Modal, Select, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { isUnknownOutcome, rentalWriteErrorKey, roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useMoveOptions } from '../../hooks/use-room-rental';
import { useMoveRoomRental } from '../../hooks/use-room-rental-mutations';
import { moveReasonKey } from '../../rental-view';
import type { MoveResult, RoomRental } from '../../schemas/room-rental.schema';
import { ChangeReasonField, DetailRows, FeedbackLine, ShiftClosedAction, useResultGate } from './rental-dialog-parts';

type MoveRentalDialogProps = {
  rental: RoomRental | null;
  onClose: () => void;
  onViewSchedule: () => void;
  onDone: (result: MoveResult) => void;
};

/**
 * D3 "Chuyển phòng" (480px, BH10Extend pattern). Targets and the current charge come from the
 * server and are fetched only while the dialog is open; the rate does not change (R12).
 */
export function MoveRentalDialog({ rental, onClose, onViewSchedule, onDone }: MoveRentalDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={rental !== null} onClose={onClose} size={480} centered title={t('roomBookings.rental.move.title')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      {rental && <MoveForm key={rental.id} rental={rental} onDone={onDone} onViewSchedule={onViewSchedule} />}
    </Modal>
  );
}

function MoveForm({ rental, onDone, onViewSchedule }: Pick<MoveRentalDialogProps, 'onDone' | 'onViewSchedule'> & { rental: RoomRental }) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const options = useMoveOptions(rental.id, true);
  const move = useMoveRoomRental(rental.id);
  const gate = useResultGate(rental.id);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const scheduleButton = useRef<HTMLButtonElement>(null);
  const unknownOutcome = move.error !== null && isUnknownOutcome(move.error);
  useEffect(() => {
    if (unknownOutcome) scheduleButton.current?.focus();
  }, [unknownOutcome]);

  // A failed refresh of the old rental's options cannot tell us whether the write committed.
  if (unknownOutcome) {
    const target = options.data?.rooms.find((room) => String(room.id) === roomId);
    return (
      <Stack gap="md" align="flex-start">
        <Alert w="100%" color="warning" icon={<CafeIcon name="info" />} title={t('roomBookings.rental.move.unknownTitle')}>
          {t('roomBookings.rental.move.unknownBody')}
        </Alert>
        <DetailRows rows={[
          [t('roomBookings.rental.move.sourceRoom'), rental.room.code],
          ...(target ? [[t('roomBookings.rental.move.selectedRoom'), target.code] as [string, string]] : []),
        ]} />
        <Button ref={scheduleButton} leftSection={<CafeIcon name="calendar" />} onClick={onViewSchedule}>
          {t('roomBookings.rental.move.viewSchedule')}
        </Button>
      </Stack>
    );
  }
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
        data={data} value={roomId} onChange={(value) => { if (move.busy) return; move.reset(); setRoomId(value); }} searchable nothingFoundMessage={t('roomBookings.rental.move.noTargets')}
        disabled={!anyAvailable || move.busy} data-autofocus
      />
      {!anyAvailable && <Text size="sm" c="dimmed">{t('roomBookings.rental.move.noTargets')}</Text>}
      <ChangeReasonField value={reason} onChange={setReason} disabled={move.busy} />
      <FeedbackLine
        message={move.error ? t(rentalWriteErrorKey(move.error)) : null}
        action={<ShiftClosedAction error={move.error} rentalId={rental.id} />}
      />
      <Button size="md" fullWidth loading={move.busy} disabled={roomId === null}
        onClick={() => roomId && move.submit({ id: rental.id, roomId: Number(roomId), reason }, gate.guard(onDone))}>
        {t('roomBookings.rental.move.confirm')}
      </Button>
    </Stack>
  );
}
