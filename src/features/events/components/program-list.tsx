'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Modal,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Tooltip,
  VisuallyHidden,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import tableStyles from '@/shared/ui/data-table.module.css';
import { ListPagination, listPageSizes, summarizeListPage } from '@/shared/ui/list-pagination';
import { PortalIcon } from '@/features/portal/components/portal-icon';
import { programErrorKey } from '../api/programs.api';
import { useDeleteProgram, useProgramAreas, useProgramDetail, usePrograms } from '../hooks/use-programs';
import { ProgramAreaSelect } from './program-area-select';
import { ProgramWriteError, programWriteBlock } from './program-write-error';
import {
  canEditOrDeleteDraft,
  formatProgramCode,
  formatVietnamDateTime,
  formatVietnamTime,
  formatVnd,
  getProgramDisplayState,
  programKinds,
  programStatuses,
  MIN_PROGRAM_DATE,
  MAX_PROGRAM_DATE,
  programDateFilters,
  type Program,
  type ProgramKind,
  type ProgramSort,
  type ProgramStatus,
} from '../schemas/program.schema';
import { displayStateColor, ProgramDetailModal } from './program-detail-modal';
import { ProgramFormModal } from './program-form-modal';
import { RecurringBatchModal } from './recurring-batch-modal';

const tooltipEvents = { hover: true, focus: true, touch: true };

function ProgramDeleteModal({
  program,
  pending,
  error,
  onClose,
  onConfirm,
  onMissing,
}: {
  program: Program | null;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (program: Program) => void;
  onMissing: () => void;
}) {
  const { t } = useTranslation();
  const detail = useProgramDetail(program?.id ?? null, onMissing);
  const block = programWriteBlock(error, detail.data, program?.revision);
  const ready = detail.isSuccess && detail.fetchStatus === 'idle' && !block && !pending;

  return (
    <Modal
      opened={program !== null}
      onClose={() => {
        if (!pending) onClose();
      }}
      closeOnClickOutside={!pending}
      closeOnEscape={!pending}
      size={480}
      centered
      title={t('events.programs.deleteTitle')}
      closeButtonProps={{ 'aria-label': t('auth.closeDialog'), disabled: pending }}
    >
      <Stack gap="md">
        {!pending && <ProgramWriteError error={error} block={block} programId={program?.id} />}
        {detail.isPaused && <Text role="status">{t('events.programs.paused')}</Text>}
        {detail.error && !pending && (
          <Alert color="error" role="alert">
            {t(programErrorKey(detail.error), { defaultValue: t('auth.errors.generic') })}
            <Button size="xs" variant="subtle" onClick={() => void detail.refetch()}>{t('retry')}</Button>
          </Alert>
        )}
        <Stack gap="xs">
          {program && (
            <Stack gap={2}>
              <Text size="sm" fw={600}>{program.name}</Text>
              <Text size="xs" c="dimmed">{formatProgramCode(program.id)}</Text>
            </Stack>
          )}
          <Text size="sm" c="dimmed">
            {t('events.programs.deleteNotice')}
          </Text>
        </Stack>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" size="sm" onClick={onClose} disabled={pending} data-autofocus>
            {t('foundations.cancel')}
          </Button>
          <Button
            color="error"
            size="sm"
            loading={pending}
            leftSection={<CafeIcon name="trash" />}
            disabled={!ready}
            onClick={() => program && ready && onConfirm(program)}
          >
            {t('studyRooms.actions.delete')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * Staff event program browser (SK01): supports special & recurring programs,
 * acoustic-area conflict-safe creation, draft editing/deletion, and derived lifecycle statuses.
 */
export function ProgramList() {
  const { t } = useTranslation();
  const directory = useProgramAreas();
  const [areaId, setAreaId] = useState<number | null>(null);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof listPageSizes)[number]>(listPageSizes[0]);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<ProgramKind | null>(null);
  const [statusFilter, setStatusFilter] = useState<ProgramStatus | null>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sort, setSort] = useState<ProgramSort>('startsAt.asc');

  const [formModal, setFormModal] = useState<{ opened: boolean; program: Program | null }>({
    opened: false,
    program: null,
  });
  const [batchModalOpened, setBatchModalOpened] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [deletingProgram, setDeletingProgram] = useState<Program | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; color: string } | null>(null);

  const dates = programDateFilters(fromDate, toDate);
  const invalidOrder = fromDate && toDate && fromDate > toDate;

  const list = usePrograms({
    page,
    pageSize,
    search: search.trim(),
    kind: kindFilter,
    status: statusFilter,
    areaId,
    from: dates?.from ?? null,
    to: dates?.to ?? null,
    sort,
  }, !!dates);

  const deleteMutation = useDeleteProgram();

  const totalPages = list.data?.pagination.totalPages;
  const pageCount = totalPages ?? 0;
  const currentPage = Math.min(page, Math.max(1, pageCount));

  if (totalPages !== undefined && page > Math.max(1, totalPages)) {
    setPage(Math.max(1, totalPages));
  }

  function handleMissing() {
    setDetailId(null);
    setDeletingProgram(null);
    setFormModal({ opened: false, program: null });
    setFeedback({ message: t('events.programs.errors.PROGRAM_NOT_FOUND'), color: 'error' });
    void list.refetch();
  }

  return (
    <Stack gap="md">
      <Paper withBorder p="md">
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Group gap="sm" wrap="wrap" align="flex-start">
              <Select
                aria-label={t('events.programs.fields.kind')}
                placeholder={t('events.programs.fields.kind')}
                clearable
                value={kindFilter}
                data={programKinds.map((value) => ({
                  value,
                  label: t(`events.programs.kinds.${value}`),
                }))}
                onChange={(value) => {
                  setKindFilter(programKinds.find((kind) => kind === value) ?? null);
                  setPage(1);
                }}
              />

              <Select
                aria-label={t('events.programs.fields.status')}
                placeholder={t('events.programs.fields.status')}
                clearable
                value={statusFilter}
                data={programStatuses.map((value) => ({
                  value,
                  label: t(`events.programs.status.${value}`),
                }))}
                onChange={(value) => {
                  setStatusFilter(programStatuses.find((status) => status === value) ?? null);
                  setPage(1);
                }}
              />

              <ProgramAreaSelect
                directory={directory}
                filter
                value={areaId}
                onChange={value => {
                  setAreaId(value);
                  setPage(1);
                }}
              />

              <TextInput
                type="date"
                min={MIN_PROGRAM_DATE}
                max={MAX_PROGRAM_DATE}
                aria-label={t('events.programs.fromDate')}
                placeholder={t('events.programs.fromDate')}
                value={fromDate}
                onChange={(event) => {
                  setFromDate(event.currentTarget.value);
                  setPage(1);
                }}
              />

              <TextInput
                type="date"
                min={MIN_PROGRAM_DATE}
                max={MAX_PROGRAM_DATE}
                aria-label={t('events.programs.toDate')}
                placeholder={t('events.programs.toDate')}
                value={toDate}
                error={!dates ? t(invalidOrder
                  ? 'events.programs.errors.dateRangeInvalid'
                  : 'events.programs.errors.timestampRange') : undefined}
                onChange={(event) => {
                  setToDate(event.currentTarget.value);
                  setPage(1);
                }}
              />

              <TextInput
                size="sm"
                className={tableStyles.search}
                leftSection={<PortalIcon name="search" />}
                leftSectionPointerEvents="none"
                aria-label={t('events.programs.search')}
                placeholder={t('events.programs.searchPlaceholder')}
                maxLength={150}
                value={search}
                onChange={(event) => {
                  setSearch(event.currentTarget.value);
                  setPage(1);
                }}
              />
            </Group>

            <Group gap="xs" wrap="wrap">
              <Button
                variant="default"
                size="sm"
                leftSection={<CafeIcon name="plus" />}
                onClick={() => setBatchModalOpened(true)}
              >
                {t('events.programs.createRecurring')}
              </Button>
              <Button
                size="sm"
                leftSection={<CafeIcon name="plus" />}
                onClick={() => setFormModal({ opened: true, program: null })}
              >
                {t('events.programs.createSpecial')}
              </Button>
            </Group>
          </Group>

          {feedback && (
            <Alert
              color={feedback.color}
              withCloseButton
              closeButtonLabel={t('studyRooms.dismiss')}
              onClose={() => setFeedback(null)}
            >
              {feedback.message}
            </Alert>
          )}

          {list.error && (
            <Alert color="error" role="alert" icon={<CafeIcon name="info" />}>
              {t(programErrorKey(list.error), { defaultValue: t('auth.errors.generic') })}
              <Button size="xs" variant="subtle" onClick={() => void list.refetch()}>{t('retry')}</Button>
            </Alert>
          )}

          <Table.ScrollContainer minWidth={880} type="native" className={tableStyles.scroll}>
            <Table stickyHeader className={tableStyles.list} aria-label={t('events.tabs.programs')} aria-busy={list.isFetching}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t('events.programs.fields.code')}</Table.Th>
                  <Table.Th
                    aria-sort={
                      sort === 'name.asc'
                        ? 'ascending'
                        : sort === 'name.desc'
                          ? 'descending'
                          : 'none'
                    }
                  >
                    <Group gap={4} wrap="nowrap">
                      {t('events.programs.fields.name')}
                      <ActionIcon
                        variant={sort.startsWith('name.') ? 'light' : 'subtle'}
                        size="sm"
                        aria-label={t('events.programs.sortName')}
                        title={t('events.programs.sortName')}
                        onClick={() => {
                          setSort((current) => (current === 'name.asc' ? 'name.desc' : 'name.asc'));
                          setPage(1);
                        }}
                      >
                        <Box
                          style={{
                            display: 'flex',
                            transform: sort === 'name.desc' ? 'scaleY(-1)' : undefined,
                          }}
                        >
                          <PortalIcon name="sort" />
                        </Box>
                      </ActionIcon>
                    </Group>
                  </Table.Th>
                  <Table.Th>{t('events.programs.fields.kind')}</Table.Th>
                  <Table.Th
                    aria-sort={
                      sort === 'startsAt.asc'
                        ? 'ascending'
                        : sort === 'startsAt.desc'
                          ? 'descending'
                          : 'none'
                    }
                  >
                    <Group gap={4} wrap="nowrap">
                      {t('events.programs.fields.timeRange')}
                      <ActionIcon
                        variant={sort.startsWith('startsAt.') ? 'light' : 'subtle'}
                        size="sm"
                        aria-label={t('events.programs.sortStartsAt')}
                        title={t('events.programs.sortStartsAt')}
                        onClick={() => {
                          setSort((current) =>
                            current === 'startsAt.asc' ? 'startsAt.desc' : 'startsAt.asc',
                          );
                          setPage(1);
                        }}
                      >
                        <Box
                          style={{
                            display: 'flex',
                            transform: sort === 'startsAt.desc' ? 'scaleY(-1)' : undefined,
                          }}
                        >
                          <PortalIcon name="sort" />
                        </Box>
                      </ActionIcon>
                    </Group>
                  </Table.Th>
                  <Table.Th>{t('events.programs.fields.capacityLimit')}</Table.Th>
                  <Table.Th>{t('events.programs.fields.status')}</Table.Th>
                  <Table.Th>{t('auth.actions')}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {!dates || list.isPaused || list.isPending ? (
                  <Table.Tr>
                    <Table.Td colSpan={7}>
                      <Text role="status" c="dimmed" ta="center" py="md">
                        {t(!dates ? 'events.programs.errors.dateRequired'
                          : list.isPaused ? 'events.programs.paused' : 'auth.loading')}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ) : !list.data?.items.length ? (
                  <Table.Tr>
                    <Table.Td colSpan={7}>
                      <Text c="dimmed" ta="center" py="md">
                        {t('events.programs.empty')}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ) : (
                  list.data.items.map((program) => {
                    const displayState = getProgramDisplayState(program);
                    const editable = list.isSuccess && canEditOrDeleteDraft(program);
                    return (
                      <Table.Tr key={program.id}>
                        <Table.Td>{formatProgramCode(program.id)}</Table.Td>
                        <Table.Td>
                          <Text size="sm" fw={500}>
                            {program.name}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {directory.name(program.areaId) ?? t('events.programs.areaLabel', { id: program.areaId })}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Badge variant="light" size="sm" tt="none">
                            {t(`events.programs.kinds.${program.kind}`)}
                          </Badge>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">
                            {formatVietnamDateTime(program.startsAt)} –{' '}
                            {formatVietnamTime(program.endsAt)}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          {program.specialEvent ? (
                            <Box>
                              <Text size="sm">
                                {t('events.programs.capacityUnit', {
                                  count: program.specialEvent.capacityLimit,
                                })}
                              </Text>
                              <Text size="xs" c="dimmed">
                                {program.specialEvent.surchargePerPerson === 0
                                  ? t('events.programs.freeLabel')
                                  : formatVnd(program.specialEvent.surchargePerPerson)}
                              </Text>
                            </Box>
                          ) : (
                            <Text size="sm" c="dimmed">
                              {t('events.programs.freeLabel')}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <Badge variant="dot" color={displayStateColor(displayState)}>
                            {t(`events.programs.displayState.${displayState}`)}
                          </Badge>
                          {program.publicationState === 'UPDATING' && (
                            <Text size="xs">{t('events.programs.scheduleUpdating')}</Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <Box pos="relative">
                            <Group gap={4} wrap="nowrap">
                              <Button
                                variant="default"
                                size="xs"
                                leftSection={<CafeIcon name="eye" size={14} />}
                                onClick={() => setDetailId(program.id)}
                              >
                                {t('studyRooms.actions.detail')}
                              </Button>
                              <Button
                                component={Link}
                                href={`/portal/events/${program.id}`}
                                variant="default"
                                size="xs"
                              >
                                {t('events.workspace.openInvitations')}
                              </Button>
                              <Tooltip
                                label={t('events.programs.deleteLocked')}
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
                                    !editable ? `program-locked-${program.id}` : undefined
                                  }
                                  onClick={
                                    editable
                                      ? () => setFormModal({ opened: true, program })
                                      : undefined
                                  }
                                >
                                  {t('studyRooms.actions.edit')}
                                </Button>
                              </Tooltip>
                              <Tooltip
                                label={t('events.programs.deleteLocked')}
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
                                    !editable ? `program-locked-${program.id}` : undefined
                                  }
                                  onClick={
                                    editable
                                      ? () => {
                                          if (deleteMutation.isPending) return;
                                          deleteMutation.reset();
                                          setDeletingProgram(program);
                                        }
                                      : undefined
                                  }
                                >
                                  {t('studyRooms.actions.delete')}
                                </Button>
                              </Tooltip>
                            </Group>
                            {!editable && (
                              <VisuallyHidden id={`program-locked-${program.id}`}>
                                {t('events.programs.deleteLocked')}
                              </VisuallyHidden>
                            )}
                          </Box>
                        </Table.Td>
                      </Table.Tr>
                    );
                  })
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>

          {dates && list.data && page === currentPage && (
            <ListPagination
              summary={summarizeListPage(list.data.pagination, list.data.items.length)}
              label={t('events.tabs.programs')} pageSize={pageSize} pageSizes={listPageSizes}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            />
          )}
        </Stack>
      </Paper>

      <ProgramFormModal
        onMissing={handleMissing}
        opened={formModal.opened}
        program={formModal.program}
        onClose={() => setFormModal({ opened: false, program: null })}
        onSaved={() => {
          setFeedback({ message: t('events.programs.saved'), color: 'success' });
        }}
      />

      <RecurringBatchModal
        opened={batchModalOpened}
        onClose={() => setBatchModalOpened(false)}
        onCreated={(result) => {
          setFeedback({ message: t('events.programs.batchCreated', { count: result.createdCount }), color: 'success' });
        }}
      />

      <ProgramDetailModal
        onMissing={handleMissing}
        programId={detailId}
        onClose={() => setDetailId(null)}
        onEdit={(program) => {
          setDetailId(null);
          setFormModal({ opened: true, program });
        }}
      />

      <ProgramDeleteModal
        onMissing={handleMissing}
        program={deletingProgram}
        pending={deleteMutation.isPending}
        error={deleteMutation.error}
        onClose={() => {
          if (!deleteMutation.isPending) setDeletingProgram(null);
        }}
        onConfirm={async (program) => {
          try {
            await deleteMutation.mutateAsync({ id: program.id, revision: program.revision });
            setDeletingProgram((current) => (current?.id === program.id ? null : current));
            setFeedback({ message: t('events.programs.deleted'), color: 'success' });
          } catch {
            // Error is shown in the confirmation dialog.
          }
        }}
      />
    </Stack>
  );
}
