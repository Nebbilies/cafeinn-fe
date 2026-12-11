import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Group, NativeSelect, Paper, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { currentBusinessPeriod, reportPeriodSchema } from '@/shared/lib/calendar-date';
import { ListPagination } from '@/shared/ui/list-pagination';
import { profitAccessOptions } from '../api/profit-report.queries';
import { reportStatuses, type ProfitListFilters, type ProfitPeriod } from '../api/profit-report.schema';
import { useProfitDetail, useProfitHistory, useProfitPreview } from '../hooks/use-profit-reports';
import { ProfitReconciliation } from './profit-reconciliation';
import { ProfitStatement } from './profit-statement';
import { ProfitDenied, ProfitError } from './profit-feedback';

const pageSizes = [10, 25, 50] as const;
export function ProfitReports({ accountId }: { accountId: number }) {
  const { t } = useTranslation('profit');
  const session = useQuery(sessionQuery);
  const manageAccess = useQuery(profitAccessOptions(accountId, 'manage'));
  const manage = Boolean(session.data?.permissions.includes('reports.manage'));
  const [filters, setFilters] = useState<ProfitListFilters>(() => ({ ...currentBusinessPeriod(), page: 1, pageSize: 10, status: '' }));
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState<ProfitPeriod | null>(null);
  const [created, setCreated] = useState(false);
  const period = { fromDate: filters.fromDate, toDate: filters.toDate };
  const valid = reportPeriodSchema.safeParse(period).success;
  const manageRetry = useProfitPreview(accountId, period, false);
  const history = useProfitHistory(accountId, filters);
  const lastPage = Math.max(1, history.data?.pagination.totalPages ?? filters.page);
  const outside = filters.page > lastPage;
  if (outside && history.isSuccess && history.isFetchedAfterMount && history.fetchStatus === 'idle') setFilters({ ...filters, page: lastPage });
  const data = valid && !outside ? history.data : undefined;
  const id = valid ? selectedId ?? data?.items[0]?.id ?? null : null;
  const detail = useProfitDetail(accountId, id);
  function filter(changes: Partial<ProfitListFilters>) { setSelectedId(null); setCreated(false); setFilters(value => ({ ...value, ...changes, page: 1 })); }
  if (history.denied || detail.denied) return <ProfitDenied retry={() => history.refetch()} pending={history.isFetching} />;
  return <Stack>
    <Paper withBorder p="md"><Group align="end">
      <TextInput type="date" label={t('fromDate')} required value={filters.fromDate} onChange={event => filter({ fromDate: event.target.value })} />
      <TextInput type="date" label={t('toDate')} required value={filters.toDate} onChange={event => filter({ toDate: event.target.value })} />
      <NativeSelect label={t('reportStatus')} value={filters.status} onChange={event => filter({ status: event.target.value as ProfitListFilters['status'] })} data={[{ value: '', label: t('allStatuses') }, ...reportStatuses.map(value => ({ value, label: t('statuses.' + value) }))]} />
      <Button variant="default" loading={history.isFetching || detail.isFetching} disabled={!valid} onClick={() => { void history.refetch(); if (id !== null) void detail.refetch(); }}>{t('refresh')}</Button>
      {manage && !manageAccess.data && <Button disabled={!valid} onClick={() => setCreating(period)}>{t('create')}</Button>}
    </Group><Text size="sm" c="dimmed" mt="sm">{t('periodHint')}</Text></Paper>
    {manageAccess.data && <Group><Text role="alert">{t('manageDenied')}</Text>{manageRetry.expenses.error && <ProfitError error={manageRetry.expenses.error} />}<Button variant="default" disabled={!valid} loading={manageRetry.expenses.isFetching} onClick={() => manageRetry.expenses.refetch()}>{t('common:auth.retry')}</Button></Group>}
    {!valid && <Text role="alert" c="error">{t('invalidPeriod')}</Text>}
    {created && <Text role="status">{t('created')}</Text>}
    {history.error && <ProfitError error={history.error} />}
    {valid && !data && !history.error && <Text role="status">{t('loading')}</Text>}
    {data && <Paper withBorder p="md" aria-busy={history.isFetching}>
      <Title order={3} mb="sm">{t('history')}</Title>
      {data.items.length ? <Table.ScrollContainer minWidth={600}><Table aria-label={t('history')}>
        <Table.Thead><Table.Tr>{['version', 'period', 'reportStatus', 'dataStatus', 'actions'].map(field => <Table.Th key={field}>{t(field)}</Table.Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>{data.items.map(report => <Table.Tr key={report.id} bg={report.id === id ? 'var(--cafe-background-hover)' : undefined}>
          <Table.Td>v{report.version}</Table.Td><Table.Td>{report.fromDate} – {report.toDate}</Table.Td><Table.Td><Badge color={report.status === 'CHECKED' ? 'success' : 'warning'}>{t('statuses.' + report.status)}</Badge></Table.Td><Table.Td>{t('dataStatuses.' + report.dataCompleteness)}</Table.Td><Table.Td><Button size="xs" variant="light" onClick={() => setSelectedId(report.id)}>{t('viewVersion', { version: report.version })}</Button></Table.Td>
        </Table.Tr>)}</Table.Tbody>
      </Table></Table.ScrollContainer> : <Text>{t('empty')}</Text>}
      <ListPagination label={t('pages')} pageSize={filters.pageSize} pageSizes={pageSizes} summary={{ page: filters.page, pageCount: lastPage, total: data.pagination.totalItems, start: data.pagination.totalItems ? (filters.page - 1) * filters.pageSize + 1 : 0, end: Math.min(filters.page * filters.pageSize, data.pagination.totalItems) }} onPageChange={page => { setSelectedId(null); setFilters({ ...filters, page }); }} onPageSizeChange={pageSize => filter({ pageSize })} />
    </Paper>}
    {valid && id !== null && <>
      {detail.error && <Group><ProfitError error={detail.error} /><Button variant="default" onClick={() => detail.refetch()}>{t('refresh')}</Button></Group>}
      {!detail.data && !detail.error && <Text role="status">{t('loading')}</Text>}
      {detail.data && <ProfitStatement key={detail.data.id} report={detail.data} accountId={accountId} manage={manage} onNewVersion={() => setCreating({ fromDate: detail.data!.fromDate, toDate: detail.data!.toDate })} />}
    </>}
    {creating && manage && <ProfitReconciliation accountId={accountId} period={creating} onClose={() => setCreating(null)} onCreated={report => {
      setCreating(null); setCreated(true); setSelectedId(report.id); setFilters(value => ({ ...value, fromDate: report.fromDate, toDate: report.toDate, status: '', page: 1 }));
    }} />}
  </Stack>;
}
