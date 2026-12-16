'use client';

import { Alert, Badge, Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { scheduleErrorKey } from '../api/schedules.api';
import { useScheduleReview } from '../hooks/use-schedules';
import { formatProgramCode, type Program } from '../schemas/program.schema';
import { bookingTermsChange } from '../schemas/schedule-draft';
import { canPublishChecklist, type ScheduleVersion } from '../schemas/schedule.schema';

export function PublishChecklistModal({ program, target, ready, pending, error, onClose, onConfirm }: {
  program: Program;
  target: ScheduleVersion;
  ready: boolean;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t, i18n } = useTranslation();
  const review = useScheduleReview(program.id, target.id, target.programRevision);
  const { data } = review;
  const publish = target.status === 'FINALIZED';
  const current = program.revision === target.programRevision && ready;
  const authorized = current && !pending && review.isSuccess && review.fetchStatus === 'idle' &&
    !!data && data.versionId === target.id && data.items.length > 0 &&
    (publish ? canPublishChecklist(data) : data.canFinalize && data.items.every(item => item.status !== 'FAIL'));

  return (
    <Modal opened centered size="lg" title={t('events.schedules.review')}
      onClose={() => { if (!pending) onClose(); }} closeButtonProps={{ disabled: pending, 'aria-label': t('auth.closeDialog') }}>
      <Stack>
        <Group justify="space-between">
          <Text fw={600}>{formatProgramCode(program.id)} · {target.snapshot?.program.name ?? program.name} · v{target.version}</Text>
          <Button variant="subtle" size="xs" loading={review.isFetching} disabled={pending}
            onClick={() => void review.refetch()}>{t('events.invitations.actions.refresh')}</Button>
        </Group>
        {review.isPending && review.fetchStatus === 'fetching' && <Text role="status">{t('auth.loading')}</Text>}
        {review.error && <Alert role="alert" color="error">
          {t(scheduleErrorKey(review.error), { defaultValue: t('auth.errors.generic') })}
        </Alert>}
        {review.isPaused && <Alert color="warning">{t('events.programs.paused')}</Alert>}
        {data?.items.map((item, index) => (
          <Paper key={index} withBorder p="sm">
            <Group justify="space-between" align="flex-start" wrap="nowrap">
              <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                {t('events.schedules.' + (item.status === 'FAIL' ? 'errors.' : 'checks.') + item.code,
                  { defaultValue: item.message })}
                {item.status === 'FAIL' && i18n.exists('events.schedules.errors.' + item.code) && (
                  <Text component="span" display="block" size="xs" c="dimmed">{item.message}</Text>
                )}
              </Text>
              <Badge style={{ flexShrink: 0 }} color={colors[item.status]} variant="light" tt="none">
                {t('events.schedules.checkOutcome.' + item.status)}
              </Badge>
            </Group>
            {(!!item.slotIds.length || !!item.artistId) && (
              <Text size="xs" c="dimmed" mt={4}>
                {item.slotIds.map(id => '#' + id).join(', ')}
                {item.artistId && ' · ' + t('events.invitations.fields.artist') + ' #' + item.artistId}
              </Text>
            )}
          </Paper>
        ))}
        {publish && bookingTermsChange(program, target.snapshot) &&
          <Alert color="warning">{t('events.schedules.bookingImpact')}</Alert>}
        {!pending && !authorized && !review.isFetching &&
          <Alert color="warning">{t(current ? 'events.schedules.blocked' : 'events.programs.errors.STALE_PROGRAM')}</Alert>}
        {error && <Alert role="alert" color="error">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" disabled={pending} onClick={onClose}>{t('foundations.cancel')}</Button>
          <Button disabled={!authorized} loading={pending} onClick={() => { if (authorized) onConfirm(); }}>
            {t(publish ? 'events.schedules.actions.confirmPublish' : 'events.schedules.actions.finalize')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

const colors = { PASS: 'success', FAIL: 'error', NOT_APPLICABLE: 'neutral' };
