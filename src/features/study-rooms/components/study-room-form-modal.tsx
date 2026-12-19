'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Group, Modal, NumberInput, Stack, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { StudyRoom, StudyRoomInput } from '../types/study-room.types.ts';
import { validateStudyRoomForm, type StudyRoomFormErrors, type StudyRoomFormField } from '../schemas/study-room.schema.ts';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import { codeFieldValue } from '../study-room-list.ts';

type StudyRoomFormModalProps = {
  opened: boolean;
  /** The room being edited; omit to create a room. */
  room?: StudyRoom;
  /** The code a new room starts with (L2); empty until the server answered. */
  suggestedCode: string;
  /** Sends the values; rejects with the error to show (a duplicate code appears under the field). */
  onSubmit: (input: StudyRoomInput) => Promise<void>;
  /** Translation key of the last refusal, set by the page while the dialog stays open. */
  errorKey: string | null;
  codeTaken: boolean;
  onClose: () => void;
};

export function StudyRoomFormModal({ opened, room, suggestedCode, onSubmit, errorKey, codeTaken, onClose }: StudyRoomFormModalProps) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} size={640} centered title={t(room ? 'studyRooms.editTitle' : 'studyRooms.createTitle')} closeButtonProps={{ 'aria-label': t('studyRooms.close') }}>
      {/* Keyed so each opening starts from the selected room's saved values. The late code suggestion does not remount the form: that would drop the focus and what was typed. */}
      {opened && <StudyRoomForm key={room?.id ?? 'new'} room={room} suggestedCode={suggestedCode} errorKey={errorKey} codeTaken={codeTaken} onCancel={onClose} onSubmit={onSubmit} />}
    </Modal>
  );
}

type FormValues = { code: string; name: string; capacity: number | string; hourlyRate: number | string; minimumDurationMinutes: number | string; amenities: string };

type StudyRoomFormProps = Pick<StudyRoomFormModalProps, 'room' | 'suggestedCode' | 'errorKey' | 'codeTaken' | 'onSubmit'> & { onCancel: () => void };

function StudyRoomForm({ room, suggestedCode, errorKey, codeTaken, onCancel, onSubmit }: StudyRoomFormProps) {
  const { t, i18n } = useTranslation();
  const singleFlight = useSingleFlight();
  const [sending, setSending] = useState(false);
  const [values, setValues] = useState<FormValues>(() => ({
    code: room?.code ?? '', name: room?.name ?? '', capacity: room?.capacity ?? '', hourlyRate: room?.hourlyRate ?? '',
    minimumDurationMinutes: room?.minimumDurationMinutes ?? 60, amenities: room?.amenities ?? '',
  }));
  const [codeEdited, setCodeEdited] = useState(false);
  const [errors, setErrors] = useState<StudyRoomFormErrors>({});
  // An edited room shows its own code; a new room shows the suggestion until the user types one.
  const code = room ? values.code : codeFieldValue({ edited: codeEdited, typed: values.code }, suggestedCode);
  const thousandSeparator = i18n.language === 'en' ? ',' : '.';
  const decimalSeparator = i18n.language === 'en' ? '.' : ',';

  const update = <K extends StudyRoomFormField>(field: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  };
  const errorFor = (field: StudyRoomFormField) => (errors[field] ? t(`studyRooms.errors.${errors[field]}`) : undefined);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateStudyRoomForm({ ...values, code });
    if (!result.data) { setErrors(result.errors); return; }
    const input = result.data;
    void singleFlight(async () => {
      setSending(true);
      try { await onSubmit(input); } catch { /* The page shows the refusal through errorKey. */ } finally { setSending(false); }
    });
  };

  return (
    <form onSubmit={submit} noValidate>
      <Stack gap="md">
        {errorKey && !codeTaken && <Alert color="error" role="alert">{t(errorKey)}</Alert>}
        <TextInput size="md" label={t('studyRooms.fields.code')} value={code} onChange={(event) => { setCodeEdited(true); update('code', event.currentTarget.value); }} error={errorFor('code') ?? (codeTaken && errorKey ? t(errorKey) : undefined)} required maxLength={10} />
        <TextInput size="md" label={t('studyRooms.fields.name')} value={values.name} onChange={(event) => update('name', event.currentTarget.value)} error={errorFor('name')} required data-autofocus maxLength={50} />
        <NumberInput size="md" label={t('studyRooms.fields.capacity')} value={values.capacity} onChange={(value) => update('capacity', value)} error={errorFor('capacity')} required allowDecimal={false} allowNegative={false} min={1} max={255} hideControls />
        <NumberInput size="md" label={t('studyRooms.fields.hourlyRate')} value={values.hourlyRate} onChange={(value) => update('hourlyRate', value)} error={errorFor('hourlyRate')} required allowDecimal={false} allowNegative={false} thousandSeparator={thousandSeparator} decimalSeparator={decimalSeparator} hideControls />
        <NumberInput size="md" label={t('studyRooms.fields.minimumDuration')} value={values.minimumDurationMinutes} onChange={(value) => update('minimumDurationMinutes', value)} error={errorFor('minimumDurationMinutes')} required allowDecimal={false} allowNegative={false} min={1} max={65535} hideControls />
        <TextInput size="md" label={t('studyRooms.fields.amenities')} value={values.amenities} onChange={(event) => update('amenities', event.currentTarget.value)} error={errorFor('amenities')} />
        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" size="md" onClick={onCancel}>{t('studyRooms.cancel')}</Button>
          <Button type="submit" size="md" loading={sending}>{t('studyRooms.save')}</Button>
        </Group>
      </Stack>
    </form>
  );
}
