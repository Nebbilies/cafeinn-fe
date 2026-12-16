'use client';

import { useState } from 'react';
import { Alert, Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { isUncertainProgramWrite } from '../api/programs.api';
import { scheduleErrorKey } from '../api/schedules.api';
import { useScheduleWrite } from '../hooks/use-schedules';
import { formatProgramCode, type Program } from '../schemas/program.schema';
import { cancelProgramFormSchema } from '../schemas/schedule.schema';

export type LifecycleTarget = { programRevision: number } & (
  | { action: 'cancel' | 'disrupt' }
  | { action: 'release'; invitationId: number; artistName: string }
);

export function ProgramLifecycleModal({ target, ready, program, onClose, onDone }: {
  target: LifecycleTarget;
  ready: boolean;
  program: Program;
  onClose: () => void;
  onDone: (queued: number, revision: number) => void;
}) {
  const { t } = useTranslation();
  const write = useScheduleWrite(program.id);
  const [reason, setReason] = useState('');
  const parsed = cancelProgramFormSchema.safeParse({ reason });
  const stale = target.programRevision !== program.revision;
  const uncertain = isUncertainProgramWrite(write.error);
  const enabled = ready && !stale && !write.busy && !uncertain && parsed.success;

  return (
    <Modal opened centered size="lg" onClose={() => { if (!write.isPending) onClose(); }}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: write.isPending }}
      title={t('events.schedules.lifecycle.' + target.action)}>
      <form onSubmit={event => {
        event.preventDefault();
        if (!enabled || !parsed.success) return;
        write.mutate({ ...target, reason: parsed.data.reason }, {
          onSuccess: result => onDone(result.queued ?? 0, result.revision),
        });
      }}>
        <Stack>
          <Text fw={600}>{program.name}</Text>
          <Text size="xs" c="dimmed">{formatProgramCode(program.id)}</Text>
          {target.action === 'release' && <Text>{target.artistName}</Text>}
          <Alert color="warning">{t('events.schedules.lifecycle.' + target.action + 'Notice')}</Alert>
          {write.error && <Alert color="error" role="alert">
            {t(uncertain ? 'events.schedules.uncertainWrite' : scheduleErrorKey(write.error),
              { defaultValue: t('auth.errors.generic') })}
          </Alert>}
          {stale && !write.isPending && <Alert color="warning">{t('events.programs.errors.STALE_PROGRAM')}</Alert>}
          <Textarea required label={t(target.action === 'cancel'
            ? 'events.schedules.fields.cancelReason' : 'events.schedules.reason')}
            value={reason} maxLength={255} minRows={3} autosize disabled={write.isPending}
            onChange={event => setReason(event.currentTarget.value)} data-autofocus />
          <Group justify="flex-end">
            <Button variant="default" disabled={write.isPending} onClick={onClose}>{t('foundations.cancel')}</Button>
            <Button color="error" type="submit" disabled={!enabled} loading={write.isPending}>
              {t('events.schedules.lifecycle.' + target.action + 'Confirm')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
