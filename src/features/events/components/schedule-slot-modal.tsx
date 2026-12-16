'use client';

import { useState } from 'react';
import { Alert, Button, Group, Modal, Select, SimpleGrid, Stack, Textarea, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import {
  defaultSlotFormValues, doesInvitationMatchSlotTime, scheduleSlotFormSchema, scheduleSlotKinds,
  slotToFormValues, toSlotPayload, validateSlotAgainstProgram, type ScheduleSnapshot,
} from '../schemas/schedule.schema';
import type { DraftSlot } from '../schemas/schedule-draft';

export function ScheduleSlotModal({ slot, program, disabled, onClose, onApply }: {
  slot?: DraftSlot;
  program: ScheduleSnapshot['program'];
  disabled: boolean;
  onClose: () => void;
  onApply: (slot: DraftSlot) => void;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState(() => slot ? slotToFormValues(slot) : defaultSlotFormValues(program));
  const [error, setError] = useState('');
  const parsed = scheduleSlotFormSchema.safeParse(values);
  const payload = parsed.success ? toSlotPayload(parsed.data) : null;
  const moved = !!slot && !!payload && !doesInvitationMatchSlotTime(slot, payload);
  const assigned = !!slot?.assignments.length;
  const requiresRelink = assigned && (moved || values.kind !== slot.kind || values.stage.trim() !== slot.stage);

  function apply(event: React.FormEvent) {
    event.preventDefault();
    if (disabled || requiresRelink || !parsed.success || !payload) return;
    if (Object.keys(validateSlotAgainstProgram(parsed.data, program)).length) {
      setError('events.schedules.errors.SLOT_OUTSIDE_PROGRAM');
      return;
    }
    onApply({
      ...payload,
      ...(slot && !moved && { startsAt: slot.startsAt, endsAt: slot.endsAt }),
      id: slot?.id, rowKey: slot?.rowKey ?? crypto.randomUUID(),
      content: parsed.data.content || null,
      assignments: slot?.assignments ?? [],
    });
    onClose();
  }

  return (
    <Modal opened centered onClose={onClose} size="lg"
      title={t(slot ? 'events.schedules.editSlotTitle' : 'events.schedules.addSlotTitle')}>
      <form onSubmit={apply}>
        <Stack>
          <SimpleGrid cols={{ base: 1, xs: 2 }}>
            <Select label={t('events.schedules.fields.kind')} required allowDeselect={false}
              value={values.kind} data={scheduleSlotKinds.map(value => ({
                value, label: t('events.schedules.slotKind.' + value),
              }))} onChange={value => {
                const kind = scheduleSlotKinds.find(item => item === value);
                if (kind) setValues({ ...values, kind });
              }} />
            <TextInput required label={t('events.schedules.fields.stage')} value={values.stage} maxLength={50}
              onChange={event => setValues({ ...values, stage: event.currentTarget.value })} />
          </SimpleGrid>
          <SimpleGrid cols={{ base: 1, xs: 3 }}>
            {(['eventDate', 'startTime', 'endTime'] as const).map(field => (
              <TextInput key={field} required type={field === 'eventDate' ? 'date' : 'time'}
                step={field === 'eventDate' ? undefined : 0.001} value={values[field]}
                label={t('events.programs.fields.' + field)}
                onChange={event => { setError(''); setValues({ ...values, [field]: event.currentTarget.value }); }} />
            ))}
          </SimpleGrid>
          <Textarea autosize minRows={3} maxLength={4000} label={t('events.schedules.content')}
            value={values.content ?? ''} onChange={event => setValues({ ...values, content: event.currentTarget.value })} />
          {requiresRelink && <Alert color="warning">{t('events.schedules.relink')}</Alert>}
          {(!parsed.success || error) && <Alert color="error" role="alert">
            {t(error || 'events.schedules.errors.INVALID_INPUT')}
          </Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>{t('foundations.cancel')}</Button>
            <Button type="submit" disabled={disabled || !parsed.success || requiresRelink}>{t('events.schedules.apply')}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
