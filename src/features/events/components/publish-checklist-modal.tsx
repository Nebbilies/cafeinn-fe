'use client';

import { Alert, Badge, Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { scheduleErrorKey } from '../api/schedules.api';
import { useScheduleReview } from '../hooks/use-schedules';
import { formatVietnamDateTime, formatVietnamTime, type Program } from '../schemas/program.schema';
import { bookingTermsChange } from '../schemas/schedule-draft';
import { canPublishChecklist, type ScheduleVersion } from '../schemas/schedule.schema';

const colors = { PASS: 'success', FAIL: 'error', NOT_APPLICABLE: 'neutral' } as const;
const outcomes = ['FAIL', 'PASS', 'NOT_APPLICABLE'] as const;

export function PublishChecklistModal({ program, target, ready, pending, error, onClose, onOpenInvitations, onConfirm }: {
  program: Program;
  target: ScheduleVersion;
  ready: boolean;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onOpenInvitations: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const review = useScheduleReview(program.id, target.id, target.programRevision);
  const { data } = review;
  const reviewedProgram = target.snapshot?.program ?? program;
  const publish = target.status === 'FINALIZED';
  const current = program.revision === target.programRevision && ready;
  const authorized = current && !pending && review.isSuccess && review.fetchStatus === 'idle' &&
    !!data && data.versionId === target.id && data.items.length > 0 &&
    (publish ? canPublishChecklist(data) : data.canFinalize && data.items.every(item => item.status !== 'FAIL'));

  return (
    <Modal opened centered size="lg" title={t('events.schedules.review')}
      onClose={() => { if (!pending) onClose(); }}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}>
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" gap="sm">
          <Stack gap={4}>
            <Text fw={600}>{reviewedProgram.name}</Text>
            <Text size="sm" c="dimmed">
              {formatVietnamDateTime(reviewedProgram.startsAt)} – {formatVietnamTime(reviewedProgram.endsAt)}
            </Text>
            <Group gap="xs">
              <Badge variant="light" color="neutral" tt="none">v{target.version}</Badge>
              <Text size="xs">{t('events.programs.kinds.' + reviewedProgram.kind)}</Text>
            </Group>
          </Stack>
          <Button variant="subtle" size="xs" loading={review.isFetching} disabled={pending}
            onClick={() => void review.refetch()}>{t('events.invitations.actions.refresh')}</Button>
        </Group>
        {review.isPending && review.fetchStatus === 'fetching' && <Text role="status" size="sm">{t('auth.loading')}</Text>}
        {review.error && <Alert role="alert" color="error">
          {t(scheduleErrorKey(review.error), { defaultValue: t('auth.errors.generic') })}
        </Alert>}
        {review.isPaused && <Alert color="warning">{t('events.programs.paused')}</Alert>}
        {outcomes.map(status => {
          const items = data?.items.filter(item => item.status === status) ?? [];
          if (!items.length) return null;

          return (
            <Stack key={status} gap="xs">
              <Group gap="xs">
                <Text component="h3" fw={600} size="sm">
                  {t(status === 'FAIL' ? 'events.schedules.attention' : 'events.schedules.checkOutcome.' + status)}
                </Text>
                <Badge variant="light" color={colors[status]}>{items.length}</Badge>
              </Group>
              {items.map((item, index) => {
                const slots = target.slots.filter(slot => item.slotIds.includes(slot.id));
                const artist = (slots.length ? slots : target.slots).flatMap(slot => slot.assignments)
                  .find(row => row.artistId === item.artistId);
                return <Paper key={index} withBorder p="sm">
                  <Stack gap={4} align="flex-start">
                    <Text size="sm">
                      {t('events.schedules.' + (status === 'FAIL' ? 'errors.' : 'checks.') + item.code,
                        { defaultValue: item.message })}
                    </Text>
                    {artist && <Text size="xs" c="dimmed">{artist.artistName}</Text>}
                    {slots.map(slot => <Text size="xs" c="dimmed" key={slot.id}>
                      {t('events.schedules.conflictingSlot', {
                        name: slot.content || t('events.schedules.slotKind.' + slot.kind),
                        stage: slot.stage, start: formatVietnamTime(slot.startsAt), end: formatVietnamTime(slot.endsAt),
                      })}
                    </Text>)}
                    {status === 'FAIL' && ['ARTIST_CONFIRMATION', 'INVITATION_MISMATCH'].includes(item.code) &&
                      <Button size="compact-xs" variant="subtle" disabled={pending} onClick={onOpenInvitations}>
                        {t('events.schedules.viewInvitations')}
                      </Button>}
                  </Stack>
                </Paper>;
              })}
            </Stack>
          );
        })}
        {publish && bookingTermsChange(program, target.snapshot) &&
          <Alert color="warning">{t('events.schedules.bookingImpact')}</Alert>}
        {!pending && !authorized && !review.isFetching && !review.error && !review.isPaused &&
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
