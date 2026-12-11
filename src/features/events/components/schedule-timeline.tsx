'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Modal,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  Tooltip,
  VisuallyHidden,
} from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import tableStyles from '@/shared/ui/data-table.module.css';
import { scheduleErrorKey } from '../api/schedules.api';
import {
  useCreateScheduleVersion,
  useDeleteScheduleSlot,
  useFinalizeScheduleVersion,
  useProgramSchedules,
  useRemoveSlotAssignment,
} from '../hooks/use-schedules';
import { formatArtistCode } from '../schemas/artist.schema';
import {
  formatVietnamDateTime,
  formatVietnamTime,
  type Program,
} from '../schemas/program.schema';
import {
  createVersionReasonSchema,
  detectScheduleGaps,
  isLatestDraft,
  isVersionEditable,
  type AssignmentStatus,
  type ScheduleSlot,
  type ScheduleSlotKind,
  type ScheduleVersion,
  type ScheduleVersionStatus,
} from '../schemas/schedule.schema';
import { AssignmentModal } from './assignment-modal';
import { PublishChecklistModal } from './publish-checklist-modal';
import { ScheduleSlotModal } from './schedule-slot-modal';

const tooltipEvents = { hover: true, focus: true, touch: true };

function versionStatusColor(status: ScheduleVersionStatus): string {
  switch (status) {
    case 'DRAFT':
      return 'neutral';
    case 'FINALIZED':
      return 'info';
    case 'PUBLISHED':
      return 'success';
    case 'SUPERSEDED':
      return 'neutral';
  }
}

function slotKindColor(kind: ScheduleSlotKind): string {
  switch (kind) {
    case 'SOUNDCHECK':
      return 'info';
    case 'PERFORMANCE':
      return 'cafe';
    case 'BREAK':
      return 'neutral';
    case 'PREPARATION':
      return 'warning';
  }
}

function assignmentStatusColor(status: AssignmentStatus): string {
  switch (status) {
    case 'PARTICIPATING':
      return 'success';
    case 'PENDING':
      return 'warning';
    case 'NOT_PARTICIPATING':
      return 'error';
  }
}

function CreateVersionModal({
  opened,
  requiresReason,
  cloneSource,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  opened: boolean;
  requiresReason: boolean;
  cloneSource: ScheduleVersion | null;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (payload: { reason?: string; cloneFromVersionId?: number }) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [cloneFromCurrent, setCloneFromCurrent] = useState(Boolean(cloneSource));
  const [reasonError, setReasonError] = useState<string | undefined>(undefined);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    if (requiresReason) {
      const parsed = createVersionReasonSchema.safeParse({ reason });
      if (!parsed.success) {
        setReasonError(parsed.error.issues[0]?.message);
        return;
      }
      setReasonError(undefined);
      onConfirm({
        reason: parsed.data.reason,
        cloneFromVersionId: cloneFromCurrent && cloneSource ? cloneSource.id : undefined,
      });
      return;
    }

    setReasonError(undefined);
    const trimmed = reason.trim();
    onConfirm({
      reason: trimmed || undefined,
      cloneFromVersionId: cloneFromCurrent && cloneSource ? cloneSource.id : undefined,
    });
  };

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (!pending) onClose();
      }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={500}
      centered
      title={t('events.schedules.createVersionTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {error ? (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(scheduleErrorKey(error), { defaultValue: t('auth.errors.generic') })}
            </Alert>
          ) : null}

          <Alert color="info" icon={<CafeIcon name="info" />}>
            {t('events.schedules.createVersionNotice')}
          </Alert>

          {cloneSource && (
            <Checkbox
              checked={cloneFromCurrent}
              disabled={pending}
              label={t('events.schedules.cloneFromLabel', { version: cloneSource.version })}
              onChange={(event) => setCloneFromCurrent(event.currentTarget.checked)}
            />
          )}

          <Textarea
            label={t('events.schedules.fields.reason')}
            placeholder={t('events.schedules.placeholders.reason')}
            required={requiresReason}
            disabled={pending}
            minRows={2}
            autosize
            maxLength={255}
            value={reason}
            error={reasonError ? t(reasonError) : undefined}
            onChange={(e) => setReason(e.currentTarget.value)}
            data-autofocus
          />

          <Group justify="flex-end" gap="sm">
            <Button variant="default" size="sm" onClick={onClose} disabled={pending}>
              {t('foundations.cancel')}
            </Button>
            <Button type="submit" size="sm" loading={pending}>
              {t('events.schedules.actions.newVersion')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function DeleteSlotModal({
  slot,
  canConfirm = true,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  slot: ScheduleSlot | null;
  canConfirm?: boolean;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (slot: ScheduleSlot) => void;
}) {
  const { t } = useTranslation();

  return (
    <Modal
      opened={slot !== null}
      onClose={() => {
        if (!pending) onClose();
      }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={460}
      centered
      title={t('events.schedules.deleteSlotTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <Stack gap="md">
        {error ? (
          <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
            {t(scheduleErrorKey(error), { defaultValue: t('auth.errors.generic') })}
          </Alert>
        ) : null}

        {slot && (
          <Stack gap="xs">
            <Text size="sm" fw={600}>
              {t(`events.schedules.slotKind.${slot.kind}`)} · {slot.stage} ·{' '}
              {formatVietnamDateTime(slot.startsAt)} – {formatVietnamTime(slot.endsAt)}
            </Text>
            <Text size="sm" c="dimmed">
              {t('events.schedules.deleteSlotNotice')}
            </Text>
          </Stack>
        )}

        <Group justify="flex-end" gap="sm">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending} data-autofocus>
            {t('foundations.cancel')}
          </Button>
          <Button
            color="error"
            size="sm"
            loading={pending}
            disabled={!canConfirm}
            leftSection={<CafeIcon name="trash" />}
            onClick={() => slot && canConfirm && onConfirm(slot)}
          >
            {t('studyRooms.actions.delete')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * Versioned schedule timeline with slot CRUD, artist assignments, finalization,
 * and BM14 pre-publish checklist (SK03 / BL-049).
 */
export function ScheduleTimeline({ program }: { program: Program }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const mountedRef = useRef(true);

  const [selectedVersionId, setSelectedVersionId] = useState<number | null>(null);
  const [createVersionModal, setCreateVersionModal] = useState<{
    opened: boolean;
    cloneSource: ScheduleVersion | null;
  }>({
    opened: false,
    cloneSource: null,
  });
  const [slotModal, setSlotModal] = useState<{
    opened: boolean;
    versionId: number | null;
    slot: ScheduleSlot | null;
  }>({
    opened: false,
    versionId: null,
    slot: null,
  });
  const [assignSlot, setAssignSlot] = useState<{
    versionId: number;
    slot: ScheduleSlot;
  } | null>(null);
  const [deletingSlot, setDeletingSlot] = useState<{
    versionId: number;
    slot: ScheduleSlot;
  } | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const schedulesQuery = useProgramSchedules(program.id);
  const createVersionMutation = useCreateScheduleVersion(program.id);
  const deleteSlotMutation = useDeleteScheduleSlot(program.id);
  const removeAssignmentMutation = useRemoveSlotAssignment(program.id);
  const finalizeMutation = useFinalizeScheduleVersion(program.id);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const denied = [
    schedulesQuery.error,
    createVersionMutation.error,
    deleteSlotMutation.error,
    removeAssignmentMutation.error,
    finalizeMutation.error,
  ].find(
    (value) => value instanceof ApiError && (value.status === 401 || value.code === 'FORBIDDEN'),
  );

  useEffect(() => {
    if (denied) {
      client.removeQueries({ queryKey: ['private'] });
      window.location.replace(
        denied instanceof ApiError && denied.status === 401 ? '/login' : '/portal',
      );
    }
  }, [denied, client]);

  if (denied) return null;

  const versions = [...(schedulesQuery.data ?? [])].sort((a, b) => b.version - a.version);
  const activeVersion =
    (selectedVersionId !== null
      ? versions.find((item) => item.id === selectedVersionId)
      : undefined) ??
    versions[0] ??
    null;

  const isCancelled = program.status === 'CANCELLED';
  const editable = activeVersion
    ? isVersionEditable(activeVersion, versions, program.status)
    : false;
  const canFinalize =
    !isCancelled && activeVersion !== null && isLatestDraft(activeVersion, versions);
  const canOpenPublish = !isCancelled && activeVersion?.status === 'FINALIZED';
  const canCreateVersion = !isCancelled && schedulesQuery.isSuccess;
  const editDisabledLabel = isCancelled
    ? t('events.schedules.cancelledProgramNotice')
    : t('events.schedules.onlyDraftAction');

  const slotModalVersion =
    slotModal.versionId !== null
      ? (versions.find((item) => item.id === slotModal.versionId) ?? null)
      : null;
  const canSubmitSlot =
    slotModal.opened &&
    slotModalVersion !== null &&
    isVersionEditable(slotModalVersion, versions, program.status);

  const assignVersion = assignSlot
    ? (versions.find((item) => item.id === assignSlot.versionId) ?? null)
    : null;
  const canSubmitAssign =
    assignSlot !== null &&
    assignVersion !== null &&
    isVersionEditable(assignVersion, versions, program.status);

  const deletingVersion = deletingSlot
    ? (versions.find((item) => item.id === deletingSlot.versionId) ?? null)
    : null;
  const canConfirmDelete =
    deletingSlot !== null &&
    deletingVersion !== null &&
    isVersionEditable(deletingVersion, versions, program.status);

  const sortedSlots = activeVersion
    ? [...activeVersion.scheduleSlots].sort(
        (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
      )
    : [];
  const gaps = editable ? detectScheduleGaps(sortedSlots) : [];

  return (
    <Stack gap="md">
      <Paper withBorder p="md">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Group gap="sm" wrap="wrap">
              {versions.length > 0 && activeVersion && (
                <Select
                  aria-label={t('events.schedules.versionLabel')}
                  allowDeselect={false}
                  value={String(activeVersion.id)}
                  data={versions.map((ver) => ({
                    value: String(ver.id),
                    label: t('events.schedules.versionOption', {
                      version: ver.version,
                      status: t(`events.schedules.versionStatus.${ver.status}`),
                    }),
                  }))}
                  onChange={(value) => {
                    if (value) setSelectedVersionId(Number(value));
                  }}
                />
              )}

              {activeVersion && (
                <Badge variant="dot" color={versionStatusColor(activeVersion.status)}>
                  {t(`events.schedules.versionStatus.${activeVersion.status}`)}
                </Badge>
              )}
            </Group>

            <Group gap="xs" wrap="wrap">
              <Button
                variant="default"
                size="sm"
                leftSection={<CafeIcon name="plus" />}
                disabled={!canCreateVersion}
                onClick={() => {
                  createVersionMutation.reset();
                  setCreateVersionModal({ opened: true, cloneSource: activeVersion });
                }}
              >
                {t('events.schedules.actions.newVersion')}
              </Button>

              {activeVersion && (
                <>
                  <Tooltip
                    label={editDisabledLabel}
                    disabled={editable}
                    events={tooltipEvents}
                    withinPortal
                  >
                    <Button
                      variant="default"
                      size="sm"
                      leftSection={<CafeIcon name="plus" />}
                      data-disabled={!editable || undefined}
                      aria-disabled={!editable || undefined}
                      onClick={
                        editable
                          ? () =>
                              setSlotModal({
                                opened: true,
                                versionId: activeVersion.id,
                                slot: null,
                              })
                          : undefined
                      }
                    >
                      {t('events.schedules.actions.addSlot')}
                    </Button>
                  </Tooltip>

                  <Tooltip
                    label={t('events.schedules.onlyLatestDraftFinalize')}
                    disabled={canFinalize}
                    events={tooltipEvents}
                    withinPortal
                  >
                    <Button
                      variant="light"
                      size="sm"
                      loading={finalizeMutation.isPending}
                      data-disabled={!canFinalize || undefined}
                      aria-disabled={!canFinalize || undefined}
                      onClick={
                        canFinalize
                          ? async () => {
                              if (finalizeMutation.isPending) return;
                              try {
                                const updated = await finalizeMutation.mutateAsync(
                                  activeVersion.id,
                                );
                                if (!mountedRef.current) return;
                                setFeedback(
                                  t('events.schedules.finalized', { version: updated.version }),
                                );
                              } catch {
                                // Error shown inline.
                              }
                            }
                          : undefined
                      }
                    >
                      {t('events.schedules.actions.finalize')}
                    </Button>
                  </Tooltip>

                  <Tooltip
                    label={t('events.schedules.onlyFinalizedPublish')}
                    disabled={canOpenPublish}
                    events={tooltipEvents}
                    withinPortal
                  >
                    <Button
                      size="sm"
                      data-disabled={!canOpenPublish || undefined}
                      aria-disabled={!canOpenPublish || undefined}
                      onClick={canOpenPublish ? () => setPublishOpen(true) : undefined}
                    >
                      {t('events.schedules.actions.publishCheck')}
                    </Button>
                  </Tooltip>
                </>
              )}
            </Group>
          </Group>

          {activeVersion?.reason && (
            <Text size="xs" c="dimmed">
              {t('events.schedules.fields.reason')}: {activeVersion.reason}
            </Text>
          )}

          {activeVersion && !editable && (
            <Alert color="info" icon={<CafeIcon name="info" />}>
              {isCancelled
                ? t('events.schedules.cancelledProgramNotice')
                : t('events.schedules.lockedNotice', {
                    version: activeVersion.version,
                    status: t(`events.schedules.versionStatus.${activeVersion.status}`),
                  })}
            </Alert>
          )}

          {gaps.length > 0 && (
            <Alert color="warning" icon={<CafeIcon name="info" />}>
              {t('events.schedules.gapsWarning', { count: gaps.length })}
            </Alert>
          )}

          {feedback && (
            <Alert
              color="success"
              withCloseButton
              closeButtonLabel={t('studyRooms.dismiss')}
              onClose={() => setFeedback(null)}
            >
              {feedback}
            </Alert>
          )}

          {schedulesQuery.error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Text size="sm">
                  {t(scheduleErrorKey(schedulesQuery.error), {
                    defaultValue: t('auth.errors.generic'),
                  })}
                </Text>
                <Button
                  variant="default"
                  size="xs"
                  loading={schedulesQuery.isFetching}
                  onClick={() => {
                    void schedulesQuery.refetch();
                  }}
                >
                  {t('retry')}
                </Button>
              </Group>
            </Alert>
          )}

          {finalizeMutation.error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(scheduleErrorKey(finalizeMutation.error), {
                defaultValue: t('auth.errors.generic'),
              })}
            </Alert>
          )}

          {removeAssignmentMutation.error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(scheduleErrorKey(removeAssignmentMutation.error), {
                defaultValue: t('auth.errors.generic'),
              })}
            </Alert>
          )}

          {schedulesQuery.isPending ? (
            <Text role="status" c="dimmed" ta="center" py="md">
              {t('auth.loading')}
            </Text>
          ) : schedulesQuery.isError && versions.length === 0 ? null : !activeVersion ? (
            <Text c="dimmed" ta="center" py="md">
              {t('events.schedules.emptyVersions')}
            </Text>
          ) : (
            <Table.ScrollContainer minWidth={880} type="native" className={tableStyles.scroll}>
              <Table stickyHeader className={tableStyles.list}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('events.schedules.fields.timeRange')}</Table.Th>
                    <Table.Th>{t('events.schedules.fields.kind')}</Table.Th>
                    <Table.Th>{t('events.schedules.fields.stage')}</Table.Th>
                    <Table.Th>{t('events.schedules.fields.artists')}</Table.Th>
                    <Table.Th>{t('auth.actions')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {sortedSlots.length === 0 ? (
                    <Table.Tr>
                      <Table.Td colSpan={5}>
                        <Text c="dimmed" ta="center" py="md">
                          {t('events.schedules.emptySlots')}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  ) : (
                    sortedSlots.map((slot) => (
                      <Table.Tr key={slot.id}>
                        <Table.Td>
                          <Text size="sm" fw={500}>
                            {formatVietnamDateTime(slot.startsAt)} –{' '}
                            {formatVietnamTime(slot.endsAt)}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Badge color={slotKindColor(slot.kind)} variant="light" size="sm" tt="none">
                            {t(`events.schedules.slotKind.${slot.kind}`)}
                          </Badge>
                        </Table.Td>
                        <Table.Td>{slot.stage}</Table.Td>
                        <Table.Td>
                          {slot.artistAssignments.length === 0 ? (
                            <Text size="xs" c="dimmed">
                              {t('events.schedules.noArtistsAssigned')}
                            </Text>
                          ) : (
                            <Group gap="xs" wrap="wrap">
                              {slot.artistAssignments.map((assignment) => (
                                <Group key={assignment.artistId} gap={4} wrap="nowrap">
                                  <Badge
                                    variant="dot"
                                    size="sm"
                                    tt="none"
                                    color={assignmentStatusColor(assignment.status)}
                                  >
                                    {assignment.artist?.stageName ??
                                      formatArtistCode(assignment.artistId)}{' '}
                                    · {t(`events.schedules.assignmentStatus.${assignment.status}`)}
                                  </Badge>
                                  {editable && (
                                    <ActionIcon
                                      variant="subtle"
                                      color="error"
                                      size="xs"
                                      aria-label={t('events.schedules.actions.removeArtist')}
                                      title={t('events.schedules.actions.removeArtist')}
                                      disabled={removeAssignmentMutation.isPending}
                                      onClick={async () => {
                                        try {
                                          await removeAssignmentMutation.mutateAsync({
                                            versionId: activeVersion.id,
                                            slotId: slot.id,
                                            artistId: assignment.artistId,
                                          });
                                          if (!mountedRef.current) return;
                                          setFeedback(t('events.schedules.artistRemoved'));
                                        } catch {
                                          // Error rendered inline.
                                        }
                                      }}
                                    >
                                      <CafeIcon name="trash" size={12} />
                                    </ActionIcon>
                                  )}
                                </Group>
                              ))}
                            </Group>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <Box pos="relative">
                            <Group gap={4} wrap="nowrap">
                              <Tooltip
                                label={editDisabledLabel}
                                disabled={editable}
                                events={tooltipEvents}
                                withinPortal
                              >
                                <Button
                                  variant="default"
                                  size="xs"
                                  data-disabled={!editable || undefined}
                                  aria-disabled={!editable || undefined}
                                  aria-describedby={
                                    !editable ? `slot-locked-${slot.id}` : undefined
                                  }
                                  onClick={
                                    editable
                                      ? () => setAssignSlot({ versionId: activeVersion.id, slot })
                                      : undefined
                                  }
                                >
                                  {t('events.schedules.actions.assignArtist')}
                                </Button>
                              </Tooltip>
                              <Tooltip
                                label={editDisabledLabel}
                                disabled={editable}
                                events={tooltipEvents}
                                withinPortal
                              >
                                <Button
                                  variant="default"
                                  size="xs"
                                  leftSection={<CafeIcon name="pencil" size={14} />}
                                  data-disabled={!editable || undefined}
                                  aria-disabled={!editable || undefined}
                                  aria-describedby={
                                    !editable ? `slot-locked-${slot.id}` : undefined
                                  }
                                  onClick={
                                    editable
                                      ? () =>
                                          setSlotModal({
                                            opened: true,
                                            versionId: activeVersion.id,
                                            slot,
                                          })
                                      : undefined
                                  }
                                >
                                  {t('studyRooms.actions.edit')}
                                </Button>
                              </Tooltip>
                              <Tooltip
                                label={editDisabledLabel}
                                disabled={editable}
                                events={tooltipEvents}
                                withinPortal
                              >
                                <Button
                                  variant="default"
                                  size="xs"
                                  leftSection={<CafeIcon name="trash" size={14} />}
                                  data-disabled={!editable || undefined}
                                  aria-disabled={!editable || undefined}
                                  aria-describedby={
                                    !editable ? `slot-locked-${slot.id}` : undefined
                                  }
                                  onClick={
                                    editable
                                      ? () => {
                                          if (deleteSlotMutation.isPending) return;
                                          deleteSlotMutation.reset();
                                          setDeletingSlot({ versionId: activeVersion.id, slot });
                                        }
                                      : undefined
                                  }
                                >
                                  {t('studyRooms.actions.delete')}
                                </Button>
                              </Tooltip>
                            </Group>
                            {!editable && (
                              <VisuallyHidden id={`slot-locked-${slot.id}`}>
                                {editDisabledLabel}
                              </VisuallyHidden>
                            )}
                          </Box>
                        </Table.Td>
                      </Table.Tr>
                    ))
                  )}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </Stack>
      </Paper>

      <CreateVersionModal
        key={createVersionModal.opened ? 'new-ver-open' : 'new-ver-closed'}
        opened={createVersionModal.opened}
        requiresReason={versions.length > 0 || createVersionModal.cloneSource !== null}
        cloneSource={createVersionModal.cloneSource}
        pending={createVersionMutation.isPending}
        error={createVersionMutation.error}
        onClose={() => {
          if (!createVersionMutation.isPending) {
            setCreateVersionModal({ opened: false, cloneSource: null });
          }
        }}
        onConfirm={async (payload) => {
          try {
            const created = await createVersionMutation.mutateAsync(payload);
            if (!mountedRef.current) return;
            setSelectedVersionId(created.id);
            setCreateVersionModal({ opened: false, cloneSource: null });
            setFeedback(t('events.schedules.versionCreated'));
          } catch {
            // Error rendered in modal.
          }
        }}
      />

      <ScheduleSlotModal
        opened={slotModal.opened}
        program={program}
        versionId={slotModal.versionId}
        slot={slotModal.slot}
        canSubmit={canSubmitSlot}
        onClose={() => setSlotModal({ opened: false, versionId: null, slot: null })}
        onSaved={() => {
          setFeedback(t('events.schedules.slotSaved'));
        }}
      />

      <AssignmentModal
        opened={assignSlot !== null}
        programId={program.id}
        versionId={assignSlot?.versionId ?? null}
        slot={assignSlot?.slot ?? null}
        canSubmit={canSubmitAssign}
        onClose={() => setAssignSlot(null)}
        onAssigned={() => {
          setFeedback(t('events.schedules.artistAssigned'));
        }}
      />

      <DeleteSlotModal
        slot={deletingSlot?.slot ?? null}
        canConfirm={canConfirmDelete}
        pending={deleteSlotMutation.isPending}
        error={deleteSlotMutation.error}
        onClose={() => {
          if (!deleteSlotMutation.isPending) setDeletingSlot(null);
        }}
        onConfirm={async (slot) => {
          if (!deletingSlot) return;
          const targetVersionId = deletingSlot.versionId;
          const targetVersion = versions.find((item) => item.id === targetVersionId);
          if (!targetVersion || !isVersionEditable(targetVersion, versions, program.status)) {
            setDeletingSlot(null);
            return;
          }
          try {
            await deleteSlotMutation.mutateAsync({
              versionId: targetVersionId,
              slotId: slot.id,
            });
            if (!mountedRef.current) return;
            setDeletingSlot((current) =>
              current?.slot.id === slot.id && current.versionId === targetVersionId ? null : current,
            );
            setFeedback(t('events.schedules.slotDeleted'));
          } catch {
            // Error rendered in modal.
          }
        }}
      />

      <PublishChecklistModal
        opened={publishOpen}
        programId={program.id}
        version={activeVersion}
        onClose={() => setPublishOpen(false)}
        onPublished={() => {
          if (activeVersion) {
            setFeedback(t('events.schedules.published', { version: activeVersion.version }));
          }
        }}
      />
    </Stack>
  );
}
