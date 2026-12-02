'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { scheduleErrorKey } from '../api/schedules.api';
import { useCreateScheduleSlot, useUpdateScheduleSlot } from '../hooks/use-schedules';
import {
  formatVietnamDateTime,
  formatVietnamTime,
  type Program,
} from '../schemas/program.schema';
import {
  defaultSlotFormValues,
  scheduleSlotFormSchema,
  scheduleSlotKinds,
  slotToFormValues,
  toSlotPayload,
  validateSlotAgainstProgram,
  type ScheduleSlot,
  type ScheduleSlotKind,
} from '../schemas/schedule.schema';

type ScheduleSlotModalProps = {
  opened: boolean;
  program: Program;
  versionId: number | null;
  slot?: ScheduleSlot | null;
  canSubmit?: boolean;
  onClose: () => void;
  onSaved?: (slot: ScheduleSlot) => void;
};

type FormFieldErrors = Record<string, string>;

function ScheduleSlotBody({
  program,
  versionId,
  slot,
  canSubmit = true,
  onClose,
  onSaved,
  onPendingChange,
}: {
  program: Program;
  versionId: number;
  slot?: ScheduleSlot | null;
  canSubmit?: boolean;
  onClose: () => void;
  onSaved?: (slot: ScheduleSlot) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const createMutation = useCreateScheduleSlot(program.id);
  const updateMutation = useUpdateScheduleSlot(program.id);
  const mountedRef = useRef(true);

  const [initial] = useState(() => (slot ? slotToFormValues(slot) : defaultSlotFormValues(program)));
  const [kind, setKind] = useState<ScheduleSlotKind>(initial.kind);
  const [stage, setStage] = useState(initial.stage);
  const [eventDate, setEventDate] = useState(initial.eventDate);
  const [startTime, setStartTime] = useState(initial.startTime);
  const [endTime, setEndTime] = useState(initial.endTime);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});

  const pending = createMutation.isPending || updateMutation.isPending;
  const serverError = slot ? updateMutation.error : createMutation.error;
  const denied =
    serverError instanceof ApiError &&
    (serverError.status === 401 || serverError.code === 'FORBIDDEN')
      ? serverError
      : null;

  useEffect(() => {
    if (denied) {
      client.removeQueries({ queryKey: ['private'] });
      window.location.replace(denied.status === 401 ? '/login' : '/portal');
    }
  }, [denied, client]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      onPendingChange?.(false);
    };
  }, [onPendingChange]);

  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    if (!canSubmit) {
      onClose();
      return;
    }

    const parsed = scheduleSlotFormSchema.safeParse({
      eventDate,
      startTime,
      endTime,
      kind,
      stage,
    });
    if (!parsed.success) {
      const nextErrors: FormFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    const boundaryErrors = validateSlotAgainstProgram(parsed.data, program);
    if (Object.keys(boundaryErrors).length > 0) {
      setFieldErrors(boundaryErrors);
      return;
    }

    setFieldErrors({});
    const payload = toSlotPayload(parsed.data);
    try {
      const saved = slot
        ? await updateMutation.mutateAsync({ versionId, slotId: slot.id, body: payload })
        : await createMutation.mutateAsync({ versionId, body: payload });
      if (!mountedRef.current) return;
      onSaved?.(saved);
      onClose();
    } catch {
      // Error rendered inline.
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        {!canSubmit && (
          <Alert color="warning" role="alert" icon={<CafeIcon name="info" />}>
            {t('events.schedules.errors.SCHEDULE_VERSION_LOCKED')}
          </Alert>
        )}

        {serverError && !denied && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t(scheduleErrorKey(serverError), { defaultValue: t('auth.errors.generic') })}
          </Alert>
        )}

        <Text size="xs" c="dimmed">
          {t('events.invitations.programTimeHint', {
            range: `${formatVietnamDateTime(program.startsAt)} – ${formatVietnamTime(program.endsAt)}`,
          })}
        </Text>

        <Group grow align="flex-start">
          <Select
            label={t('events.schedules.fields.kind')}
            required
            disabled={pending}
            allowDeselect={false}
            value={kind}
            data={scheduleSlotKinds.map((value) => ({
              value,
              label: t(`events.schedules.slotKind.${value}`),
            }))}
            onChange={(value) => {
              const found = scheduleSlotKinds.find((item) => item === value);
              if (found) setKind(found);
            }}
            comboboxProps={{ withinPortal: false }}
          />

          <TextInput
            label={t('events.schedules.fields.stage')}
            placeholder={t('events.schedules.placeholders.stage')}
            required
            disabled={pending}
            maxLength={50}
            value={stage}
            error={fieldErrors.stage ? t(fieldErrors.stage) : undefined}
            onChange={(e) => setStage(e.currentTarget.value)}
            data-autofocus
          />
        </Group>

        <Group grow align="flex-start">
          <TextInput
            type="date"
            label={t('events.programs.fields.eventDate')}
            required
            disabled={pending}
            value={eventDate}
            error={fieldErrors.eventDate ? t(fieldErrors.eventDate) : undefined}
            onChange={(e) => setEventDate(e.currentTarget.value)}
          />
          <TextInput
            type="time"
            label={t('events.programs.fields.startTime')}
            required
            disabled={pending}
            value={startTime}
            error={fieldErrors.startTime ? t(fieldErrors.startTime) : undefined}
            onChange={(e) => setStartTime(e.currentTarget.value)}
          />
          <TextInput
            type="time"
            label={t('events.programs.fields.endTime')}
            required
            disabled={pending}
            value={endTime}
            error={fieldErrors.endTime ? t(fieldErrors.endTime) : undefined}
            onChange={(e) => setEndTime(e.currentTarget.value)}
          />
        </Group>

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
            {t('foundations.cancel')}
          </Button>
          <Button type="submit" size="sm" loading={pending} disabled={!canSubmit}>
            {t('auth.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Add or edit a schedule slot on a DRAFT schedule version (SK03Schedule).
 */
export function ScheduleSlotModal({
  opened,
  program,
  versionId,
  slot,
  canSubmit = true,
  onClose,
  onSaved,
}: ScheduleSlotModalProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);

  return (
    <Modal
      opened={opened && versionId !== null}
      onClose={() => {
        if (!saving) onClose();
      }}
      closeOnClickOutside={!saving}
      closeOnEscape={!saving}
      size={560}
      centered
      title={t(slot ? 'events.schedules.editSlotTitle' : 'events.schedules.addSlotTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: saving }}
    >
      {opened && versionId !== null && (
        <ScheduleSlotBody
          key={slot ? `edit-slot-${slot.id}` : `new-slot-${versionId}`}
          program={program}
          versionId={versionId}
          slot={slot}
          canSubmit={canSubmit}
          onClose={onClose}
          onSaved={onSaved}
          onPendingChange={setSaving}
        />
      )}
    </Modal>
  );
}
