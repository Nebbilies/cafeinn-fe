'use client';

import { useEffect, useState } from 'react';
import { Accordion, Alert, Badge, Button, Group, Modal, Pagination, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { scheduleErrorKey } from '../api/schedules.api';
import { useScheduleNotices } from '../hooks/use-schedules';
import { formatVietnamDateTime } from '../schemas/program.schema';
import type { ScheduleNotification } from '../schemas/schedule.schema';

const colors = {
  PENDING: 'neutral', SENDING: 'info', FAILED: 'error', SENT: 'success', UNCERTAIN: 'warning', SUPERSEDED: 'neutral',
};

export function ScheduleNotices({ programId, versionNumbers }: { programId: number; versionNumbers: ReadonlyMap<number, number> }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [confirmation, setConfirmation] = useState<ScheduleNotification | null>(null);
  const { notices, retry } = useScheduleNotices(programId, page);
  const total = notices.data?.pagination.totalPages;
  if (total !== undefined && page > Math.max(1, total)) setPage(Math.max(1, total));

  const ready = notices.isSuccess && notices.fetchStatus === 'idle' && !retry.isPending;
  const current = notices.data?.items.find(row => row.id === confirmation?.id);
  if (confirmation && (!current || current.status !== 'UNCERTAIN' ||
    current.attempts !== confirmation.attempts || current.recipient !== confirmation.recipient ||
    current.event !== confirmation.event || current.versionId !== confirmation.versionId || notices.isError)) setConfirmation(null);

  const retried = notices.data?.items.find(row => row.id === retry.variables?.id);
  const resetRetry = retry.reset;
  useEffect(() => {
    if (retried?.status === 'SENT' && retry.error) resetRetry();
  }, [retried?.status, retry.error, resetRetry]);
  const error = notices.error ?? (retried?.status === 'SENT' ? null : retry.error);
  return (
    <Accordion variant="contained">
      <Accordion.Item value="notifications">
        <Accordion.Control>
          <Group gap="xs">
            <Text size="sm" fw={600}>{t('events.schedules.delivery')}</Text>
            {notices.data && <Badge variant="light" color="neutral">{notices.data.pagination.totalItems}</Badge>}
          </Group>
        </Accordion.Control>
        <Accordion.Panel>
          <Stack>
            <Group justify="space-between">
              <Text size="sm" c="dimmed">{t('events.schedules.deliveryNote')}</Text>
              <Button variant="default" size="xs" loading={notices.isFetching}
                onClick={() => { retry.reset(); void notices.refetch(); }} disabled={retry.isPending}>
                {t('events.invitations.actions.refresh')}
              </Button>
            </Group>
            {error && <Alert role="alert" color="error">
              {t(scheduleErrorKey(error), { defaultValue: t('auth.errors.generic') })}
            </Alert>}
            {notices.data?.items.map(row => (
              <Group key={row.id} justify="space-between" gap="xs">
                <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <Text size="sm" fw={500}>
                    {t('events.schedules.event.' + row.event, { defaultValue: row.event })}
                  </Text>
                  <Text size="sm">{row.recipient}</Text>
                  {row.versionId && <Text size="xs" c="dimmed">
                    {versionNumbers.has(row.versionId)
                      ? t('events.schedules.noticeVersion', { version: versionNumbers.get(row.versionId) })
                      : t('events.schedules.noticeVersionCode', { id: row.versionId })}
                  </Text>}
                  <Group gap="xs">
                    <Text size="xs" c="dimmed">{t('events.schedules.attemptCount', { count: row.attempts })}</Text>
                    <Text size="xs" c="dimmed">{formatVietnamDateTime(row.lastAttemptAt ?? row.createdAt)}</Text>
                  </Group>
                </div>
                <Group gap="xs">
                  <Badge tt="none" color={colors[row.status]}>{t('events.schedules.deliveryState.' + row.status)}</Badge>
                  {['FAILED', 'PENDING', 'UNCERTAIN'].includes(row.status) &&
                    <Button size="xs" variant="default" disabled={!ready}
                      onClick={() => row.status === 'UNCERTAIN' ? setConfirmation(row) : retry.mutate(row)}>
                      {t('events.schedules.retryNotice')}
                    </Button>}
                </Group>
              </Group>
            ))}
            {!!total && total > 1 && <Pagination value={page} total={total} onChange={setPage} />}
          </Stack>
        </Accordion.Panel>
      </Accordion.Item>
      {confirmation && <Modal opened centered title={t('events.schedules.delivery')} onClose={() => setConfirmation(null)}>
        <Stack>
          <Alert color="warning">{t('events.schedules.uncertain', {
            recipient: confirmation.recipient, count: confirmation.attempts,
          })}</Alert>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmation(null)}>{t('foundations.cancel')}</Button>
            <Button disabled={!ready || !current} onClick={() => {
              retry.mutate(confirmation);
              setConfirmation(null);
            }}>{t('events.schedules.retryNotice')}</Button>
          </Group>
        </Stack>
      </Modal>}
    </Accordion>
  );
}
