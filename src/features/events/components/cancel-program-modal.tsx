'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { scheduleErrorKey } from '../api/schedules.api';
import { useCancelProgram } from '../hooks/use-schedules';
import { formatProgramCode, type Program } from '../schemas/program.schema';
import { cancelProgramFormSchema } from '../schemas/schedule.schema';

/**
 * Mandatory-reason program cancellation dialog (UC-019 / QD26).
 */
export function CancelProgramModal({
  opened,
  program,
  onClose,
  onCancelled,
}: {
  opened: boolean;
  program: Program;
  onClose: () => void;
  onCancelled?: () => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const cancelMutation = useCancelProgram(program.id);
  const mountedRef = useRef(true);

  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>(undefined);

  const pending = cancelMutation.isPending;
  const denied =
    cancelMutation.error instanceof ApiError &&
    (cancelMutation.error.status === 401 || cancelMutation.error.code === 'FORBIDDEN')
      ? cancelMutation.error
      : null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (denied) {
      client.removeQueries({ queryKey: ['private'] });
      window.location.replace(denied.status === 401 ? '/login' : '/portal');
    }
  }, [denied, client]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    const parsed = cancelProgramFormSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message);
      return;
    }

    setReasonError(undefined);
    try {
      await cancelMutation.mutateAsync(parsed.data.reason);
      if (!mountedRef.current) return;
      setReason('');
      onCancelled?.();
      onClose();
    } catch {
      // Error rendered inline.
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!pending) onClose();
      }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={520}
      centered
      title={t('events.schedules.cancelProgramTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {cancelMutation.error && !denied && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(scheduleErrorKey(cancelMutation.error), {
                defaultValue: t('auth.errors.generic'),
              })}
            </Alert>
          )}

          <Stack gap={2}>
            <Text size="sm" fw={600}>{program.name}</Text>
            <Text size="xs" c="dimmed">{formatProgramCode(program.id)}</Text>
          </Stack>

          <Alert color="warning" icon={<CafeIcon name="info" />}>
            {t('events.schedules.cancelProgramNotice')}
          </Alert>

          <Textarea
            label={t('events.schedules.fields.cancelReason')}
            placeholder={t('events.schedules.placeholders.cancelReason')}
            required
            disabled={pending}
            minRows={3}
            autosize
            maxLength={500}
            value={reason}
            error={reasonError ? t(reasonError) : undefined}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              if (reasonError) setReasonError(undefined);
            }}
            data-autofocus
          />

          <Group justify="flex-end" gap="sm" mt="xs">
            <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
              {t('foundations.cancel')}
            </Button>
            <Button type="submit" color="error" size="sm" loading={pending}>
              {t('events.schedules.actions.confirmCancelProgram')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
