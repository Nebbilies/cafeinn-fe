'use client';

import { useState } from 'react';
import { Alert, Badge, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import type { StudyRoom } from '../types/study-room.types.ts';
import { splitMinutes } from '../study-room-list.ts';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import classes from './study-rooms.module.css';

type RoomDialogProps = { room: StudyRoom | undefined; onClose: () => void };

function useFormatMinutes() {
  const { t } = useTranslation();
  return (total: number) => {
    const { hours, minutes } = splitMinutes(total);
    if (hours === 0) return t('studyRooms.duration.minutes', { count: minutes });
    if (minutes === 0) return t('studyRooms.duration.hours', { count: hours });
    return t('studyRooms.duration.hoursMinutes', { hours, minutes });
  };
}

type DetailModalProps = RoomDialogProps & {
  onEdit: (room: StudyRoom) => void;
  /** Opens the maintenance dialog of an active room (L6). */
  onMaintenance: (room: StudyRoom) => void;
  /** Reopens a room in maintenance (L9); rejects when the server refuses, shown through errorKey. */
  onReopen: (room: StudyRoom) => Promise<void>;
  errorKey: string | null;
};

export function StudyRoomDetailModal({ room, onClose, onEdit, onMaintenance, onReopen, errorKey }: DetailModalProps) {
  const { t } = useTranslation();
  const formatMoney = useFormatMoney();
  const formatMinutes = useFormatMinutes();
  const singleFlight = useSingleFlight();
  const [reopening, setReopening] = useState(false);
  const reopen = () => {
    if (!room) return;
    void singleFlight(async () => {
      setReopening(true);
      try { await onReopen(room); } catch { /* The refusal is shown through errorKey. */ } finally { setReopening(false); }
    });
  };
  const rows = room ? [
    [t('studyRooms.columns.capacity'), String(room.capacity)],
    [t('studyRooms.columns.hourlyRate'), formatMoney(room.hourlyRate)],
    [t('studyRooms.fields.minimumDuration'), formatMinutes(room.minimumDurationMinutes)],
    [t('studyRooms.fields.amenities'), room.amenities || '—'],
  ] : [];

  return (
    <Modal opened={Boolean(room)} onClose={onClose} size={640} centered title={t('studyRooms.detailTitle')} closeButtonProps={{ 'aria-label': t('studyRooms.close') }}>
      <Stack gap="lg">
        {room && (
          <Group justify="space-between" gap="xs" align="flex-start">
            <div>
              <Text component="h2" fz="xl" fw={600}>{room.name}</Text>
              <Text size="sm" c="dimmed">{room.code}</Text>
            </div>
            <Badge variant="light" color={room.status === 'ACTIVE' ? 'success' : 'warning'} size="md" tt="none">{t(`studyRooms.status.${room.status}`)}</Badge>
          </Group>
        )}
        <dl className={classes.detailList}>
          {rows.map(([label, value]) => (
            <div key={label} className={classes.detailRow}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        {errorKey && <Alert color="error" role="alert">{t(errorKey)}</Alert>}
        <Group justify="flex-end" gap="sm">
          {room?.status === 'ACTIVE' && <Button variant="default" size="sm" onClick={() => onMaintenance(room)}>{t('studyRooms.maintenance.enter')}</Button>}
          {room?.status === 'MAINTENANCE' && <Button variant="default" size="sm" loading={reopening} onClick={reopen}>{t('studyRooms.reopen')}</Button>}
          <Button variant="default" size="sm" leftSection={<CafeIcon name="pencil" />} onClick={() => room && onEdit(room)}>{t('studyRooms.actions.edit')}</Button>
          <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('studyRooms.close')}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

type DeleteModalProps = RoomDialogProps & {
  /** Sends the delete; rejects when the server refuses, and the page shows the reason through errorKey. */
  onConfirm: (room: StudyRoom) => Promise<void>;
  errorKey: string | null;
};

export function StudyRoomDeleteModal({ room, onClose, onConfirm, errorKey }: DeleteModalProps) {
  const { t } = useTranslation();
  const singleFlight = useSingleFlight();
  const [sending, setSending] = useState(false);
  const confirm = () => {
    if (!room) return;
    void singleFlight(async () => {
      setSending(true);
      try { await onConfirm(room); } catch { /* The reason is shown through errorKey. */ } finally { setSending(false); }
    });
  };
  return (
    <Modal opened={Boolean(room)} onClose={onClose} size={560} centered title={t('studyRooms.deleteTitle')} closeButtonProps={{ 'aria-label': t('studyRooms.close') }}>
      <Stack gap="lg">
        <Stack gap="xs">
          <Text size="sm" fw={600}>{room ? `${room.code} · ${room.name}` : null}</Text>
          <Text size="sm" c="dimmed">{t('studyRooms.deleteNotice')}</Text>
          {errorKey && <Alert color="error" role="alert">{t(errorKey)}</Alert>}
        </Stack>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('studyRooms.back')}</Button>
          <Button variant="default" size="sm" leftSection={<CafeIcon name="trash" />} loading={sending} onClick={confirm}>{t('studyRooms.actions.delete')}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
