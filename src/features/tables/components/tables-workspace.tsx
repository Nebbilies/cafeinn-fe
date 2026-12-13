'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Group, Paper, Popover, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { isCurrentSession } from '@/features/auth/api/session-scope';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { ListPagination } from '@/shared/ui/list-pagination';
import tableStyles from '@/shared/ui/data-table.module.css';
import {
  areaKind, areaSorts, deleteDirectoryRecord, listAreaOptions, listDirectory, operationalStatus, saveDirectoryRecord, tableSorts,
  type DirectoryMode, type DirectoryQuery,
} from '../api/tables.api';
import { DirectoryDialog, type DirectoryDialogState } from './directory-dialog';
import classes from './tables.module.css';

const sizes = [10, 25, 50] as const;

export function TablesWorkspace({ mode }: { mode: DirectoryMode }) {
  const { t } = useTranslation('tables');
  const session = useQuery(sessionQuery);
  if (!session.data) return <Text role="status">{t('loading')}</Text>;
  if (!session.data.permissions.includes('tables.manage')) return <Alert color="error" role="alert">{t('errors.FORBIDDEN')}</Alert>;
  return <Directory key={mode + session.data.sessionGeneration} mode={mode} staffId={session.data.id} generation={session.data.sessionGeneration} />;
}

function Directory({ mode, staffId, generation }: { mode: DirectoryMode; staffId: number; generation: string }) {
  const { t } = useTranslation('tables');
  const client = useQueryClient();
  const isTable = mode === 'tables';
  const scope = ['private', 'tables', staffId, generation] as const;
  const [query, setQuery] = useState<DirectoryQuery>({ page: 1, pageSize: 10, sort: isTable ? 'code.asc' : 'name.asc' });
  const [dialog, setDialog] = useState<DirectoryDialogState | null>(null);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);
  const closeFeedback = useCallback(() => setFeedback(null), [setFeedback]);
  const criteria = { ...query, search: query.search?.trim() };
  const refreshSessionOnAccessError = (error: unknown) => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)
      && isCurrentSession(client, staffId, generation, 'tables.manage')) {
      void client.invalidateQueries({ queryKey: sessionQuery.queryKey }, { cancelRefetch: false });
    }
  };
  const onReadError = (error: unknown): never => {
    refreshSessionOnAccessError(error);
    throw error;
  };
  const list = useQuery({
    queryKey: [...scope, mode, 'list', criteria],
    queryFn: ({ signal }) => listDirectory(mode, criteria, signal).catch(onReadError),
    retry: false,
  });
  const areaOptions = useQuery({
    queryKey: [...scope, 'area-options'], queryFn: ({ signal }) => listAreaOptions(signal).catch(onReadError), enabled: isTable, retry: false,
  });
  const save = useMutation({
    mutationFn: async (input: Parameters<typeof saveDirectoryRecord>[0] | { mode: DirectoryMode; deleteId: number }) => {
      if ('deleteId' in input) await deleteDirectoryRecord(input.mode, input.deleteId);
      else await saveDirectoryRecord(input);
    },
    onSuccess: (_record, input) => {
      void client.invalidateQueries({ queryKey: scope });
      setDialog(null);
      setFeedback({ id: Date.now(), text: t('deleteId' in input ? 'deleted' : 'saved') });
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) return;
      refreshSessionOnAccessError(error);
      if (error.status === 404 || error.status === 409 || error.status === 422) void client.invalidateQueries({ queryKey: scope });
    },
  });

  const pagination = list.data?.pagination;
  const pageCount = Math.max(1, pagination?.totalPages ?? query.page);
  const pageOutsideResult = query.page > pageCount;
  if (pageOutsideResult && list.isSuccess && list.isFetchedAfterMount && !list.isFetching) {
    setQuery({ ...query, page: pageCount });
  }
  const rows = pageOutsideResult ? [] : list.data?.items ?? [];
  const total = pagination?.totalItems ?? 0;
  const offset = (query.page - 1) * query.pageSize;
  const areaChoices = (areaOptions.data ?? []).map((area) => ({ value: String(area.id), label: area.name }));
  const statusChoices = operationalStatus.options.map((value) => ({ value, label: t('status.' + value) }));
  const kindChoices = areaKind.options.map((value) => ({ value, label: t('kind.' + value) }));
  const sorts = isTable ? tableSorts : areaSorts;
  const updateCriteria = (value: Partial<DirectoryQuery>) => setQuery((current) => ({ ...current, ...value, page: 1 }));
  const openDialog = (state: DirectoryDialogState) => {
    save.reset();
    setDialog(state);
  };
  const dialogError = save.error ? t('errors.' + (save.error instanceof ApiError ? save.error.code : 'generic'), { defaultValue: t('errors.generic') }) : undefined;
  const listError = list.error instanceof ApiError ? t('errors.' + list.error.code, { defaultValue: t('errors.generic') }) : t('errors.generic');
  const rowActions = (row: NonNullable<typeof list.data>['items'][number]) => (
    <Group justify="center" gap={6} wrap="nowrap">
      <Button size="sm" variant="default" leftSection={<CafeIcon name="eye" />} onClick={() => openDialog({ kind: 'detail', record: row })}>{t('details')}</Button>
      <Button size="sm" variant="default" disabled={'occupancy' in row && row.occupancy === 'OCCUPIED'} onClick={() => openDialog({ kind: 'edit', record: row })}>{t('edit')}</Button>
      <Button size="sm" variant="outline" color="error" disabled={'occupancy' in row && row.occupancy === 'OCCUPIED'} onClick={() => openDialog({ kind: 'delete', record: row })}>{t('delete')}</Button>
    </Group>
  );

  return (
    <>
      <PortalPageHeader title={t(isTable ? 'title' : 'areas')} actions={
        <>
          <Button size="sm" leftSection={<CafeIcon name="plus" />} onClick={() => openDialog({ kind: 'create' })}>{t(isTable ? 'addTable' : 'addArea')}</Button>
          <Button component={Link} href={isTable ? '/portal/tables/areas' : '/portal/tables'} size="sm" variant="default">{t(isTable ? 'areas' : 'tables')}</Button>
        </>
      } />
      <div className={classes.workspace}>
        <Paper withBorder className={classes.browser}>
          <Group justify="space-between" gap="sm">
            <Select size="sm" aria-label={t('sort')} value={query.sort} allowDeselect={false}
              data={sorts.map((value) => ({ value, label: t('sorts.' + value) }))}
              onChange={(value) => { if (value) updateCriteria({ sort: value as DirectoryQuery['sort'] }); }} />
            <Group gap="sm" className={classes.filters}>
              <Popover position="bottom-end" trapFocus>
                <Popover.Target><Button size="sm" variant={query.status || query.areaId || query.kind ? 'light' : 'default'}>{t('filters')}</Button></Popover.Target>
                <Popover.Dropdown>
                  <Stack gap="sm" className={classes.filterPopover}>
                    <Select clearable label={t('operationalStatus')} data={statusChoices} value={query.status ?? null} comboboxProps={{ withinPortal: false }}
                      onChange={(value) => updateCriteria({ status: operationalStatus.safeParse(value).data })} />
                    {isTable ? (
                      <Select clearable searchable label={t('area')} data={areaChoices} value={query.areaId === undefined ? null : String(query.areaId)}
                        comboboxProps={{ withinPortal: false }} onChange={(value) => updateCriteria({ areaId: value ? Number(value) : undefined })} />
                    ) : (
                      <Select clearable label={t('areaKind')} data={kindChoices} value={query.kind ?? null} comboboxProps={{ withinPortal: false }}
                        onChange={(value) => updateCriteria({ kind: areaKind.safeParse(value).data })} />
                    )}
                  </Stack>
                </Popover.Dropdown>
              </Popover>
              <TextInput size="sm" className={classes.search} aria-label={t(isTable ? 'searchCode' : 'searchArea')}
                placeholder={t(isTable ? 'searchCode' : 'searchArea')} maxLength={isTable ? 10 : 100}
                value={query.search ?? ''} onChange={(event) => updateCriteria({ search: event.currentTarget.value })} />
            </Group>
          </Group>
          {isTable && areaOptions.isError && (
            <Alert color="error" role="alert">{t('errors.areaOptions')} <Button size="compact-sm" variant="subtle" onClick={() => areaOptions.refetch()}>{t('retry')}</Button></Alert>
          )}
          {list.isError && (
            <Alert color="error" role="alert">{listError} <Button size="compact-sm" variant="subtle" loading={list.isFetching} onClick={() => list.refetch()}>{t('retry')}</Button></Alert>
          )}
          <Table.ScrollContainer minWidth="42rem" type="native" className={tableStyles.scroll}>
            <Table stickyHeader className={`${tableStyles.list} ${classes.table}`} aria-label={t(isTable ? 'tables' : 'areas')} aria-busy={list.isFetching}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t(isTable ? 'code' : 'name')}</Table.Th>
                  <Table.Th>{t(isTable ? 'area' : 'areaKind')}</Table.Th>
                  <Table.Th ta="center">{t(isTable ? 'seats' : 'tableCount')}</Table.Th>
                  <Table.Th>{t('operationalStatus')}</Table.Th>
                  <Table.Th className={classes.actions}>{t('actions')}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((row) => (
                  <Table.Tr key={row.id}>
                    <Table.Td>{'code' in row ? row.code : row.name}</Table.Td>
                    <Table.Td>{'areaName' in row ? row.areaName : t('kind.' + row.kind)}</Table.Td>
                    <Table.Td ta="center">{'seats' in row ? row.seats : row.tableCount}</Table.Td>
                    <Table.Td>{t('status.' + row.status)}</Table.Td>
                    <Table.Td className={classes.actions}>{rowActions(row)}</Table.Td>
                  </Table.Tr>
                ))}
                {rows.length === 0 && !list.isError && (
                  <Table.Tr><Table.Td colSpan={5} className={classes.empty}>
                    <Text role="status">{list.isPending || pageOutsideResult ? t('loading') : t('empty')}</Text>
                  </Table.Td></Table.Tr>
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <ListPagination
            summary={{ page: Math.min(query.page, pageCount), pageCount, start: rows.length ? offset + 1 : 0, end: rows.length ? offset + rows.length : 0, total }}
            pageSize={query.pageSize} pageSizes={sizes} label={t('pagination')}
            onPageChange={(page) => setQuery({ ...query, page })} onPageSizeChange={(pageSize) => updateCriteria({ pageSize })}
          />
        </Paper>
      </div>
      {dialog && (
        <DirectoryDialog mode={mode} scope={scope} dialog={dialog} areaOptions={areaOptions} error={dialogError} pending={save.isPending}
          onClose={() => setDialog(null)} onSubmit={save.mutate} />
      )}
      <FeedbackToast message={feedback} onClose={closeFeedback} />
    </>
  );
}
