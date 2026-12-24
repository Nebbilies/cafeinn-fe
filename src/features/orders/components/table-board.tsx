'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ActionIcon, Alert, Anchor, Badge, Button, Group, Menu, Paper, Select, Table, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { RefundRequestsLink } from '@/features/refunds';
import { OpenShiftLink } from '@/features/shifts';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { ListPagination } from '@/shared/ui/list-pagination';
import { parsePositiveId } from '@/shared/utils/url-id';
import { liveOrdersEnabled, liveShiftsEnabled } from '@/shared/config/env';
import { useCurrentShift } from '../hooks/use-current-shift';
import { useServiceContexts } from '../hooks/use-service-contexts';
import {
  tableAvailable, tableBoardFilters, tableBoardPageSizes, tableBoardPath, tableBoardStates, tableOrderPath,
  tableServiceState, withTableBoardFilters, type TableBoardFilters,
} from '../table-sales-navigation';
import { TableReleaseDialog, type TableReleaseTarget } from './table-release-dialog';
import classes from './table-sales.module.css';
import tableStyles from '@/shared/ui/data-table.module.css';

const occupancyColors = { VACANT: 'success', OCCUPIED: 'info', PAID: 'warning' } as const;

export function TableBoard() {
  const { t } = useTranslation('tables');
  const params = useSearchParams();
  const filters = tableBoardFilters(params);
  const contexts = useServiceContexts(true);
  const shift = useCurrentShift();
  const [target, setTarget] = useState<TableReleaseTarget | null>(null);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);
  const clearFeedback = useCallback(() => setFeedback(null), [setFeedback]);
  const tables = contexts.data?.tables ?? [];
  const areas = [...new Map(tables.map((table) => [table.area.id, table.area])).values()];
  const visible = tables.filter((table) =>
    (filters.area === null || filters.area === table.area.id)
    && (filters.state === null || (filters.state === 'INACTIVE' ? !tableAvailable(table) : tableServiceState(table) === filters.state))
    && table.code.toUpperCase().includes(filters.search.trim().toUpperCase()),
  ).sort((left, right) => left.code.localeCompare(right.code));
  const pageCount = Math.max(1, Math.ceil(visible.length / filters.pageSize));
  const page = Math.min(filters.page, pageCount);
  const offset = (page - 1) * filters.pageSize;
  const rows = visible.slice(offset, offset + filters.pageSize);
  const boardContext = { ...filters, page };
  function update(next: Partial<TableBoardFilters>) {
    window.history.replaceState(null, '', tableBoardPath({ ...filters, page: 1, ...next }));
  }
  const shiftClosed = shift.isSuccess && shift.data.shift === null;

  return (
    <>
      <PortalPageHeader title={t('sales.title')} context={t(liveOrdersEnabled ? 'sales.liveContext' : 'sales.context')} actions={
        <>
          {!liveOrdersEnabled && <RefundRequestsLink />}
          <Button component={Link} href={withTableBoardFilters('/portal/sales?choose=1', boardContext)} variant="default" size="sm">{t('sales.chooseContext')}</Button>
          <Button component={Link} href={withTableBoardFilters('/portal/sales?new=takeaway', boardContext)} size="sm" leftSection={<CafeIcon name="plus" />}>{t('sales.newTakeaway')}</Button>
        </>
      } />
      <div className={classes.workspace}>
        <Paper withBorder className={classes.browser}>
          <Group justify="flex-end" gap="sm">
            <Select
              className={classes.filter} size="sm" aria-label={t('area')} value={filters.area?.toString() ?? 'all'}
              allowDeselect={false} searchable nothingFoundMessage={t('empty')}
              data={[{ value: 'all', label: t('sales.allAreas') }, ...areas.map((area) => ({ value: String(area.id), label: area.name }))]}
              onChange={(value) => update({ area: parsePositiveId(value) })}
            />
            <Select className={classes.filter} size="sm" value={filters.state} aria-label={t('occupancy')} placeholder={t('sales.allStates')} clearable
              data={tableBoardStates.map((value) => ({ value, label: t(value === 'INACTIVE' ? 'status.INACTIVE' : 'occupancies.' + value) }))}
              onChange={(value) => update({ state: tableBoardStates.find((state) => state === value) ?? null })} />
            <TextInput className={classes.search} size="sm" value={filters.search} aria-label={t('searchCode')} placeholder={t('searchCode')} maxLength={10}
              leftSection={<CafeIcon name="search" />} leftSectionPointerEvents="none"
              onChange={(event) => update({ search: event.currentTarget.value })} />
          </Group>
          {(!liveOrdersEnabled || shiftClosed) && (
            <Group justify="space-between">
              {!liveOrdersEnabled && <Text size="xs" c="dimmed">{t('sales.demo')}</Text>}
              {shiftClosed && (
                <Group gap="xs" role="status">
                  <Text size="sm" c="dimmed">{t('sales.closeShift')}</Text>
                  {liveOrdersEnabled && !liveShiftsEnabled ? <Text size="sm" c="dimmed">{t('sales.closeShiftLive')}</Text> : <OpenShiftLink source={liveOrdersEnabled ? 'live' : 'fixture'} returnTo={tableBoardPath(boardContext)} />}
                </Group>
              )}
            </Group>
          )}
          <Table.ScrollContainer minWidth={800} type="native" className={`${tableStyles.scroll} ${classes.tableViewport}`}>
            <Table stickyHeader className={`${tableStyles.list} ${classes.table}`} aria-label={t('sales.title')} aria-busy={contexts.isFetching}>
              <Table.Thead><Table.Tr>
                <Table.Th className={classes.codeColumn}>{t('code')}</Table.Th>
                <Table.Th>{t('area')}</Table.Th>
                <Table.Th className={classes.seatColumn} ta="center">{t('seats')}</Table.Th>
                <Table.Th>{t('occupancy')}</Table.Th>
                <Table.Th className={classes.orderColumn}>{t('sales.currentOrder')}</Table.Th>
                <Table.Th className={classes.actionsColumn}>{t('actions')}</Table.Th>
              </Table.Tr></Table.Thead>
              <Table.Tbody>
                {rows.map((table) => {
                  const current = table.openOrder ?? table.latestPaidOrder;
                  const available = tableAvailable(table);
                  const state = tableServiceState(table);
                  const posHref = withTableBoardFilters(`/portal/sales?table=${table.id}`, boardContext);
                  const visitId = table.visitId;
                  const showPosAction = available && (
                    state === 'VACANT' || table.openOrder !== null || (liveOrdersEnabled && state === 'OCCUPIED')
                  );
                  const showEndAction = visitId !== null && table.openOrder === null;
                  const showEndInMenu = visitId !== null && !showEndAction;
                  const showMenu = table.hasOrderHistory || showEndInMenu;
                  const openRelease = () => {
                    if (visitId !== null) setTarget({ tableId: table.id, visitId, code: table.code });
                  };
                  return (
                    <Table.Tr key={table.id}>
                      <Table.Td>{table.code}</Table.Td>
                      <Table.Td>{table.area.name}</Table.Td>
                      <Table.Td ta="center">{table.seats}</Table.Td>
                      <Table.Td>
                        <Group gap={6}>
                          <Badge color={occupancyColors[state]} variant="light" tt="none">{t('occupancies.' + state)}</Badge>
                          {!available && <Badge color="neutral" variant="light" tt="none">{t('status.INACTIVE')}</Badge>}
                        </Group>
                      </Table.Td>
                      <Table.Td>{current ? (
                        <Anchor component={Link} href={liveOrdersEnabled ? posHref : tableOrderPath(table.id, current.id, boardContext)} size="sm">{current.code}</Anchor>
                      ) : liveOrdersEnabled && state === 'OCCUPIED' ? t('sales.noOpenOrder') : '—'}</Table.Td>
                      <Table.Td>
                        <div className={classes.rowActions}>
                          {showPosAction ? (
                            <Button component={Link} href={posHref} variant="light" size="sm">
                              {t(table.openOrder ? 'sales.resume' : 'sales.start')}
                            </Button>
                          ) : showEndAction ? (
                            <Button variant="light" size="sm" onClick={openRelease}>{t('sales.endTable')}</Button>
                          ) : null}
                          {showMenu && (
                            <Menu position="bottom-end" shadow="md" withinPortal>
                              <Menu.Target>
                                <ActionIcon className={classes.moreActions} variant="subtle" size={36} aria-label={t('sales.moreActions', { code: table.code })}>
                                  <span aria-hidden="true">⋯</span>
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                {table.hasOrderHistory && (
                                  <Menu.Item component={Link} href={tableOrderPath(table.id, undefined, boardContext)}>
                                    {t('sales.orderHistory')}
                                  </Menu.Item>
                                )}
                                {showEndInMenu && <Menu.Item onClick={openRelease}>{t('sales.endTable')}</Menu.Item>}
                              </Menu.Dropdown>
                            </Menu>
                          )}
                          {!showPosAction && !showEndAction && !showMenu && <Text c="dimmed" size="sm">—</Text>}
                        </div>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
                {rows.length === 0 && (
                  <Table.Tr><Table.Td colSpan={6} className={classes.empty}>
                    {contexts.isError ? (
                      <Alert color="error" role="alert">{t('errors.generic')} <Button size="compact-sm" variant="subtle" onClick={() => contexts.refetch()}>{t('retry')}</Button></Alert>
                    ) : <Text role="status">{contexts.isPending ? t('loading') : t('empty')}</Text>}
                  </Table.Td></Table.Tr>
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <ListPagination summary={{ page, pageCount, start: rows.length ? offset + 1 : 0, end: offset + rows.length, total: visible.length }}
            label={t('pagination')} pageSize={filters.pageSize} pageSizes={tableBoardPageSizes}
            onPageChange={(page) => update({ page })} onPageSizeChange={(pageSize) => update({ pageSize })} />
        </Paper>
      </div>
      {target && (
        <TableReleaseDialog target={target} boardFilters={boardContext} onClose={() => setTarget(null)}
          onReleased={(message) => setFeedback({ id: Date.now(), text: message })} />
      )}
      <FeedbackToast message={feedback} onClose={clearFeedback} />
    </>
  );
}
