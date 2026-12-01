'use client';

import { useEffect, useRef } from 'react';
import { Alert, Badge, Box, Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { scheduleErrorKey } from '../api/schedules.api';
import { usePublishChecklist, usePublishProgram } from '../hooks/use-schedules';
import {
  canPublishChecklist,
  type PublishCheckOutcome,
  type ScheduleVersion,
} from '../schemas/schedule.schema';

function outcomeColor(outcome: PublishCheckOutcome): string {
  switch (outcome) {
    case 'PASS':
      return 'success';
    case 'FAIL':
      return 'error';
    case 'NOT_APPLICABLE':
      return 'neutral';
  }
}

/**
 * BM14 pre-publish checklist and publish confirmation dialog (SK05).
 */
export function PublishChecklistModal({
  opened,
  programId,
  version,
  onClose,
  onPublished,
}: {
  opened: boolean;
  programId: number;
  version: ScheduleVersion | null;
  onClose: () => void;
  onPublished?: () => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const mountedRef = useRef(true);
  const checklistQuery = usePublishChecklist(version?.id ?? null, opened && version !== null);
  const publishMutation = usePublishProgram(programId);

  const pending = publishMutation.isPending;
  const denied = [checklistQuery.error, publishMutation.error].find(
    (value) => value instanceof ApiError && (value.status === 401 || value.code === 'FORBIDDEN'),
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (denied) {
      client.removeQueries({ queryKey: ['private'] });
      window.location.replace(
        denied instanceof ApiError && denied.status === 401 ? '/login' : '/portal',
      );
    }
  }, [denied, client]);

  const checklist = checklistQuery.data;
  const readyToPublish =
    checklistQuery.isSuccess && !checklistQuery.isFetching && canPublishChecklist(checklistQuery.data);

  const handlePublish = async () => {
    if (!version || pending || !readyToPublish) return;
    try {
      await publishMutation.mutateAsync(version.id);
      if (!mountedRef.current) return;
      onPublished?.();
      onClose();
    } catch {
      // Error rendered inline.
    }
  };

  return (
    <Modal
      opened={opened && version !== null}
      onClose={() => {
        if (!pending) onClose();
      }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={600}
      centered
      title={t('events.schedules.publishTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <Stack gap="md">
        {checklistQuery.isPending && (
          <Text role="status" size="sm" c="dimmed" py="sm">
            {t('auth.loading')}
          </Text>
        )}

        {checklistQuery.error && !denied && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            <Group justify="space-between" align="center" gap="sm" wrap="wrap">
              <Text size="sm">
                {t(scheduleErrorKey(checklistQuery.error), {
                  defaultValue: t('auth.errors.generic'),
                })}
              </Text>
              <Button
                variant="default"
                size="xs"
                loading={checklistQuery.isFetching}
                onClick={() => {
                  void checklistQuery.refetch();
                }}
              >
                {t('retry')}
              </Button>
            </Group>
          </Alert>
        )}

        {publishMutation.error && !denied && (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t(scheduleErrorKey(publishMutation.error), {
              defaultValue: t('auth.errors.generic'),
            })}
          </Alert>
        )}

        {checklist && version && (
          <>
            <Alert
              color={readyToPublish ? 'success' : 'warning'}
              icon={<CafeIcon name="info" />}
            >
              {readyToPublish
                ? t('events.schedules.publishReadyNote', { version: version.version })
                : checklist.items.length === 0
                  ? t('events.schedules.publishEmptyChecklistNote')
                  : t('events.schedules.publishBlockedNote')}
            </Alert>

            <Stack gap="xs">
              {checklist.items.map((item) => (
                <Paper key={item.key} withBorder p="sm" radius="sm">
                  <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap">
                    <Box style={{ minWidth: 0, flex: 1 }}>
                      <Text size="sm" fw={500}>
                        {item.label ?? item.key}
                      </Text>
                      {item.message && (
                        <Text size="xs" c="dimmed" mt={2}>
                          {item.message}
                        </Text>
                      )}
                    </Box>
                    <Badge color={outcomeColor(item.status)} variant="light" size="sm" tt="none">
                      {t(`events.schedules.checkOutcome.${item.status}`)}
                    </Badge>
                  </Group>
                </Paper>
              ))}
            </Stack>
          </>
        )}

        <Group justify="flex-end" gap="sm" mt="xs">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
            {t('foundations.cancel')}
          </Button>
          <Button
            size="sm"
            loading={pending}
            disabled={!readyToPublish}
            onClick={() => void handlePublish()}
          >
            {t('events.schedules.actions.confirmPublish')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
