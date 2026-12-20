'use client';

import { useState } from 'react';
import { Alert, Button, Group, Loader, Modal, Paper, SegmentedControl, Select, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { StudyRoom } from '../types/study-room.types.ts';
import type { EnterMaintenanceResult, MaintenanceImpact } from '../schemas/study-room.schema.ts';
import { emptyStudyRoomCriteria } from '../study-room-list.ts';
import {
  cancelChoice, choicesAfterReload, formatStayWindow, maintenanceDraftState, resolutionsOf, targetRoomLabel, transferChoice,
  type MaintenanceChoice, type MaintenanceChoices,
} from '../maintenance-view.ts';
import { studyRoomErrorCode, studyRoomErrorKey } from '../api/study-rooms.queries';
import { useMaintenanceImpact, useStudyRooms } from '../hooks/use-study-rooms';
import { useEnterMaintenance } from '../hooks/use-study-room-mutations';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { bookingCode } from '@/features/room-bookings';

// Rooms a held booking can move to: active rooms; the server checks capacity and the slot.
const targetCriteria = { ...emptyStudyRoomCriteria, status: 'ACTIVE' as const, pageSize: 50 };
const quickReasonKeys = ['broken', 'repair'] as const;

type EnterMaintenanceDialogProps = {
  /** The room to close; the dialog is open while it is set. */
  room: StudyRoom | undefined;
  onClose: () => void;
  /** The room is in maintenance; the Admin has seen the guests to call. */
  onEntered: () => void;
};

/**
 * "Tạm ngừng hoạt động" (L6–L8). There is no Figma frame: the dialog reuses the portal's modal pattern.
 * It shows the held bookings and rentals the server reports, takes one resolution per held booking, and
 * lists the guests without an email to call once the room is closed.
 */
export function EnterMaintenanceDialog({ room, onClose, onEntered }: EnterMaintenanceDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={Boolean(room)} onClose={onClose} size={720} centered title={t('studyRooms.maintenance.title')} closeButtonProps={{ 'aria-label': t('studyRooms.close') }}>
      {/* Keyed so each opening starts with no choices. */}
      {room && <EnterMaintenanceBody key={room.id} room={room} onClose={onClose} onEntered={onEntered} />}
    </Modal>
  );
}

function EnterMaintenanceBody({ room, onClose, onEntered }: { room: StudyRoom; onClose: () => void; onEntered: () => void }) {
  const { t } = useTranslation();
  const impact = useMaintenanceImpact(room.id);
  const enter = useEnterMaintenance();
  const singleFlight = useSingleFlight();
  const [choices, setChoices] = useState<MaintenanceChoices>({});
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<EnterMaintenanceResult | null>(null);
  const targets = useStudyRooms(targetCriteria, (impact.data?.bookings.length ?? 0) > 0);

  if (result) return <ManualContacts room={room} result={result} rooms={targets.data?.items} onDone={() => { onEntered(); }} />;

  if (impact.isPending) return <Group justify="center" p="lg"><Loader size="sm" /></Group>;
  if (!impact.data) {
    return (
      <Alert color="error" role="alert">
        {t(studyRoomErrorKey(impact.error))}{' '}
        <Button variant="subtle" size="compact-sm" onClick={() => void impact.refetch()}>{t('studyRooms.retry')}</Button>
      </Alert>
    );
  }

  const data = impact.data;
  const draft = maintenanceDraftState(data, choices);
  const setChoice = (bookingId: number, choice: MaintenanceChoice) => setChoices((current) => ({ ...current, [bookingId]: choice }));

  const confirm = () => {
    if (draft.disabled) return;
    void singleFlight(async () => {
      setError(null);
      try {
        const answer = await enter.mutateAsync({ id: room.id, body: { resolutions: resolutionsOf(data, choices) } });
        setResult(answer);
      } catch (failure) {
        setError(failure);
        // The plan changed under the Admin: read the preview again and keep the choices that still apply (L7).
        if (studyRoomErrorCode(failure) === 'ROOM_MAINTENANCE_PLAN_CHANGED') {
          const fresh = await impact.refetch();
          if (fresh.data) setChoices((current) => choicesAfterReload(fresh.data, current));
        }
      }
    });
  };

  return (
    <Stack gap="md">
      <Text size="sm">{t('studyRooms.maintenance.intro', { code: room.code })}</Text>
      {data.rentals.length > 0 && <RentalsBlock impact={data} />}
      {data.bookings.length === 0 && data.rentals.length === 0 && <Text size="sm" c="dimmed">{t('studyRooms.maintenance.noBookings')}</Text>}
      {data.bookings.map((booking) => {
        const choice = choices[booking.id];
        return (
          <Paper key={booking.id} withBorder p="sm" radius="md">
            <Stack gap="xs">
              <Group justify="space-between" gap="xs">
                <Group gap="xs">
                  <Text size="sm" fw={600}>{bookingCode(booking.id)}</Text>
                  <Text size="sm">{booking.contactName}</Text>
                </Group>
                <Group gap="xs" c="dimmed">
                  <CafeIcon name="clock" />
                  <Text size="sm">{formatStayWindow(booking.expectedCheckinAt, booking.expectedCheckoutAt)}</Text>
                  <Text size="sm">{t('studyRooms.maintenance.guests', { count: booking.guestCount })}</Text>
                </Group>
              </Group>
              {booking.manualContactPhone && <Text size="xs" c="dimmed">{t('studyRooms.maintenance.noEmail', { phone: booking.manualContactPhone })}</Text>}
              <SegmentedControl
                size="sm"
                aria-label={t('studyRooms.maintenance.choiceLabel', { name: booking.contactName })}
                value={choice?.action ?? ''}
                data={[{ value: 'TRANSFER', label: t('studyRooms.maintenance.transfer') }, { value: 'CANCEL', label: t('studyRooms.maintenance.cancel') }]}
                onChange={(value) => setChoice(booking.id, value === 'TRANSFER' ? transferChoice(null) : cancelChoice(''))}
              />
              {choice?.action === 'TRANSFER' && (
                <Select
                  size="sm"
                  label={t('studyRooms.maintenance.targetRoom')}
                  placeholder={t('studyRooms.maintenance.targetPlaceholder')}
                  comboboxProps={{ withinPortal: false }}
                  value={choice.targetRoomId === null ? null : String(choice.targetRoomId)}
                  data={(targets.data?.items ?? []).filter((item) => item.id !== room.id).map((item) => ({ value: String(item.id), label: `${item.name} (${item.code})` }))}
                  onChange={(value) => setChoice(booking.id, transferChoice(value === null ? null : Number(value)))}
                />
              )}
              {choice?.action === 'CANCEL' && (
                <Stack gap={6}>
                  <TextInput size="sm" label={t('studyRooms.maintenance.reason')} value={choice.reason} maxLength={255} onChange={(event) => setChoice(booking.id, cancelChoice(event.currentTarget.value))} />
                  <Group gap="xs">
                    {quickReasonKeys.map((key) => (
                      <Button key={key} variant="default" size="compact-xs" onClick={() => setChoice(booking.id, cancelChoice(t(`studyRooms.maintenance.quickReasons.${key}`)))}>
                        {t(`studyRooms.maintenance.quickReasons.${key}`)}
                      </Button>
                    ))}
                  </Group>
                </Stack>
              )}
            </Stack>
          </Paper>
        );
      })}
      {error != null && <Alert color="error" role="alert">{t(studyRoomErrorKey(error))}</Alert>}
      {draft.reason && <Text size="xs" c="dimmed" role="status">{t(`studyRooms.maintenance.blocked.${draft.reason}`)}</Text>}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={onClose}>{t('studyRooms.back')}</Button>
        <Button size="sm" disabled={draft.disabled} loading={enter.isPending} onClick={confirm} data-autofocus>{t('studyRooms.maintenance.confirm')}</Button>
      </Group>
    </Stack>
  );
}

function RentalsBlock({ impact }: { impact: MaintenanceImpact }) {
  const { t } = useTranslation();
  return (
    <Alert color="warning" role="alert" title={t('studyRooms.maintenance.rentalsTitle')}>
      <Stack gap={4}>
        {impact.rentals.map((rental) => (
          <Text key={rental.id} size="sm">{rental.contactName} · {formatStayWindow(rental.checkedInAt, rental.expectedCheckoutAt)}</Text>
        ))}
        <Text size="sm">{t('studyRooms.maintenance.rentalsHint')}</Text>
      </Stack>
    </Alert>
  );
}

function ManualContacts({ room, result, rooms, onDone }: { room: StudyRoom; result: EnterMaintenanceResult; rooms: readonly { id: number; code: string; name: string }[] | undefined; onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <Stack gap="md">
      <Text size="sm">{t('studyRooms.maintenance.done', { code: room.code })}</Text>
      {result.manualContacts.length > 0 && (
        <Stack gap="xs">
          <Text size="sm" fw={600}>{t('studyRooms.maintenance.callTitle')}</Text>
          {result.manualContacts.map((contact) => (
            <Text key={contact.bookingId} size="sm">
              {contact.contactName} · {contact.phone} · {contact.action === 'CANCEL' ? t('studyRooms.maintenance.wasCancelled') : t('studyRooms.maintenance.wasMoved', { room: targetRoomLabel(contact.targetRoomId, rooms) })}
            </Text>
          ))}
        </Stack>
      )}
      <Group justify="flex-end"><Button size="sm" onClick={onDone} data-autofocus>{t('studyRooms.close')}</Button></Group>
    </Stack>
  );
}
