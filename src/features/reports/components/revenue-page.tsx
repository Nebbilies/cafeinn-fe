'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Group, NativeSelect, Pagination, Paper, SimpleGrid, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { downloadCsv } from '@/shared/api/download-csv';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { exportRevenue, readMetrics, readRevenue } from '../api/report.api';
import { collectionParams, type CollectionFilterValues } from '../api/report-filters';
import { reportAccessOptions, revenueExportOptions } from '../api/report.queries';
import { reportSources } from '../api/report.schema';
import { useReport } from '../hooks/use-report';
import { cafeTimeZone, currentPeriod, periodParams } from '../report-period';
import { PeriodFields, QueryStatus, ReportAccessDenied, ReportError, ReportEvidence, ReportPage, ReportTable } from './report-controls';
import { ProfitReports } from './profit-reports';

export function RevenuePage() {
  return <ReportPage section="revenue">{id => <RevenueBrowser accountId={id} />}</ReportPage>;
}

function RevenueBrowser({ accountId }: { accountId: number }) {
  const { t } = useTranslation('reports');
  const [tab, setTab] = useState<string | null>('cash');
  const [filters, setFilters] = useState<CollectionFilterValues>(() => ({
    ...currentPeriod(), groupBy: 'day', method: 'ALL', source: 'ALL', shiftId: '', eventId: '', orderId: '',
  }));
  const cashParams = collectionParams(filters);
  const metricParams = periodParams(filters, { inclusiveEnd: true, maxDays: 366 });
  const valid = tab === 'cash' ? cashParams !== null : metricParams !== null;
  const options = (keys: readonly string[]) => keys.map(value => ({ value, label: t(value) }));
  return <Tabs value={tab} onChange={setTab}>
    <Tabs.List><Tabs.Tab value="cash">{t('cash')}</Tabs.Tab><Tabs.Tab value="profit">{t('profit')}</Tabs.Tab><Tabs.Tab value="metrics">{t('metrics')}</Tabs.Tab></Tabs.List>
    {tab === 'profit' ? <Tabs.Panel value="profit" pt="md"><ProfitReports accountId={accountId} /></Tabs.Panel> : <Stack mt="md">
      <Group align="end"><PeriodFields {...filters} onChange={(key, value) => setFilters({ ...filters, [key]: value })} />
        {tab === 'cash' && <>
          <NativeSelect label={t('groupBy')} data={options(['day', 'month', 'year'])} value={filters.groupBy} onChange={e => setFilters({ ...filters, groupBy: e.target.value as CollectionFilterValues['groupBy'] })} />
          <NativeSelect label={t('method')} data={options(['ALL', 'CASH', 'BANK_TRANSFER'])} value={filters.method} onChange={e => setFilters({ ...filters, method: e.target.value as CollectionFilterValues['method'] })} />
          <NativeSelect label={t('source')} data={options(['ALL', ...reportSources])} value={filters.source} onChange={e => setFilters({ ...filters, source: e.target.value as CollectionFilterValues['source'] })} />
          {(['shiftId', 'eventId', 'orderId'] as const).map(key => <TextInput key={key} inputMode="numeric" label={t(key)} value={filters[key]} onChange={e => setFilters({ ...filters, [key]: e.target.value })} />)}
        </>}
      </Group>
      {tab === 'cash' && filters.eventId.trim() && <Text size="sm" c="dimmed">{t('eventFilterHint')}</Text>}
      {!valid && <Text role="alert">{t('invalidReportFilters')}</Text>}
      <Tabs.Panel value="cash">{tab === 'cash' && cashParams && <CashReport key={cashParams.toString()} accountId={accountId} params={cashParams.toString()} />}</Tabs.Panel>
      <Tabs.Panel value="metrics">{tab === 'metrics' && metricParams && <OperationalMetrics accountId={accountId} params={metricParams.toString()} />}</Tabs.Panel>
    </Stack>}
  </Tabs>;
}

type ReportProps = { accountId: number; params: string };

function CashReport({ accountId, params }: ReportProps) {
  const { t, i18n } = useTranslation('reports');
  const [page, setPage] = useState(1);
  const search = new URLSearchParams(params);
  search.set('page', String(page));
  search.set('pageSize', '20');
  const query = useReport(accountId, 'revenue', search.toString(), signal => readRevenue(search.toString(), signal));
  const client = useQueryClient();
  const download = useMutation(revenueExportOptions(client, accountId, async () => {
    const generation = client.getQueryData(sessionQuery.queryKey)?.sessionGeneration;
    const blob = await exportRevenue(params);
    await downloadCsv(blob, 'BM27-' + new URLSearchParams(params).get('from')?.slice(0, 10) + '.csv', () => {
      const current = client.getQueryData(sessionQuery.queryKey);
      return Boolean(generation && current?.id === accountId && current.sessionGeneration === generation
        && current.permissions.includes('reports.read') && !client.getQueryData(reportAccessOptions(accountId).queryKey));
    });
  }));
  if (query.denied) return <ReportAccessDenied retry={() => query.refetch()} pending={query.isFetching} />;
  const data = query.data;
  if (!data) return <QueryStatus failed={query.isError} error={query.error} retry={() => query.refetch()} />;
  const totalPages = Math.max(1, data.pagination.totalPages);
  if (page > totalPages) setPage(totalPages);
  const money = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'VND', maximumFractionDigits: 2 });
  // Intl accepts decimal strings without converting large monetary totals to Number.
  const formatMoney = (value: string) => money.format(value as Intl.StringNumericLiteral);
  const date = new Intl.DateTimeFormat(i18n.language, { timeZone: cafeTimeZone, dateStyle: 'short', timeStyle: 'short' });
  const cards = [
    ['totalCollections', formatMoney(data.summary.collected)],
    ['totalRefunds', formatMoney(data.summary.refunded)],
    ['netCollection', formatMoney(data.summary.net)],
    ['orderCount', data.summary.orderCount],
    ['averagePayment', formatMoney(data.summary.averagePayment)],
  ] as const;
  return <Stack aria-busy={query.isFetching}>
    {query.isError && <QueryStatus failed refresh error={query.error} retry={() => query.refetch()} />}
    <ReportEvidence status={data.dataStatus} issues={data.issues} />
    <Group justify="space-between">
      <Group>
        <Button variant="default" loading={query.isFetching} onClick={() => query.refetch()}>{t('refresh')}</Button>
        <Button variant="light" loading={download.isPending} onClick={() => download.mutate()}>{t('export')} CSV</Button>
      </Group>
      <Text size="sm" c="dimmed">{t('generatedAt', { time: date.format(new Date(data.generatedAt)) })}</Text>
    </Group>
    {download.isError && <ReportError error={download.error} fallback="exportError" />}
    <SimpleGrid cols={{ base: 1, sm: 2, lg: 5 }}>{cards.map(([key, value]) => <Paper key={key} withBorder p="md">
      <Text size="sm">{t(key)}</Text><Text fw={600}>{value}</Text>
      {key === 'netCollection' && <Text size="xs" c="dimmed">{t('netHint')}</Text>}
    </Paper>)}</SimpleGrid>
    <Group>{(['fullyCollectedOrderCount', 'partiallyCollectedOrderCount', 'unclassifiedOrderCount'] as const).map(key => <Text key={key}>{t(key)}: {data.summary[key]}</Text>)}</Group>
    <Text size="sm" c="dimmed">{t('orderCountHint')}</Text>
    <ReportTable title={t('sources')} columns={['source', 'totalCollections', 'totalRefunds', 'netCollection']} numericColumns={['totalCollections', 'totalRefunds', 'netCollection']} rows={data.summary.sources.map(row => [t(row.source), formatMoney(row.collected), formatMoney(row.refunded), formatMoney(row.net)])} />
    <ReportTable title={t('buckets')} description={t('bucketsHint')} columns={['period', 'totalCollections', 'totalRefunds', 'netCollection']} numericColumns={['totalCollections', 'totalRefunds', 'netCollection']} rows={data.buckets.map(row => [row.period, formatMoney(row.collected), formatMoney(row.refunded), formatMoney(row.net)])} />
    <ReportTable title={t('movements')} description={t('movementsHint')} columns={['kind', 'transactionId', 'originalOrderId', 'occurredAt', 'source', 'method', 'shiftId', 'amount']} numericColumns={['amount']} rows={data.items.map(row => [t(row.kind), row.transactionId, row.orderId, date.format(new Date(row.occurredAt)), t(row.source), t(row.method), row.shiftId, formatMoney(row.amount)])} />
    <Group justify="space-between">
      <Text size="sm">{t('matchingRecords', { count: data.pagination.totalItems })}</Text>
      {totalPages > 1 && <Pagination aria-label={t('movementPages')} total={totalPages} value={page} onChange={setPage} />}
    </Group>
    <ReportEvidence status={data.bestSellingItems.status} itemEvidence />
    {data.bestSellingItems.status !== 'FILTERED_OUT' && <ReportTable title={t('topItems')} description={t('itemsHint')} columns={['item', 'quantity', 'salesValue']} numericColumns={['quantity', 'salesValue']} rows={data.bestSellingItems.items.map(row => [row.name, row.quantity, formatMoney(row.salesValue)])} />}
  </Stack>;
}

function OperationalMetrics({ accountId, params }: ReportProps) {
  const { t, i18n } = useTranslation('reports');
  const query = useReport(accountId, 'metrics', params, signal => readMetrics(params, signal));
  if (query.denied) return <ReportAccessDenied retry={() => query.refetch()} pending={query.isFetching} />;
  const data = query.data;
  if (!data) return <QueryStatus failed={query.isError} error={query.error} retry={() => query.refetch()} />;
  const money = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'VND' });
  const rate = new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 });
  return <Stack aria-busy={query.isFetching}>
    {query.isError && <QueryStatus failed refresh error={query.error} retry={() => query.refetch()} />}
    <Group><Button variant="default" loading={query.isFetching} onClick={() => query.refetch()}>{t('refresh')}</Button></Group>
    <ReportEvidence status={data.dataStatus} issues={data.issues} />
    <Paper withBorder p="md">
      <Text>{t('prep')}</Text><Text fw={600}>{data.averagePreparationMinutes?.toLocaleString(i18n.language) ?? t('noPreparationSamples')}</Text>
      <Text size="sm" c="dimmed">{t('preparationHint')}</Text>
    </Paper>
    <ReportTable title={t('events')} description={t('eventsHint')} columns={['event', 'bookings', 'arrivals', 'noShowRate', 'revenue']} numericColumns={['bookings', 'arrivals', 'noShowRate', 'revenue']} rows={data.events.map(r => [r.name, r.bookings, r.arrivals, rate.format(r.noShowRate), money.format(r.revenue)])} />
    <ReportTable title={t('roomUtilization')} description={t('roomUtilizationHint')} columns={['room', 'slot', 'rate']} numericColumns={['rate']} rows={data.roomUtilization.map(r => [r.room, r.slot, rate.format(r.utilizationRate)])} />
    <ReportTable title={t('artists')} description={t('artistsHint')} columns={['artist', 'events', 'arrivals', 'revenue']} numericColumns={['events', 'arrivals', 'revenue']} rows={data.artists.map(r => [r.name, r.events, r.attendance, money.format(r.revenue)])} />
    <ReportTable title={t('shifts')} columns={['shiftId', 'counted', 'expected', 'difference', 'explanation']} numericColumns={['counted', 'expected', 'difference']} rows={data.shifts.map(r => [r.shiftId, money.format(r.countedCash), money.format(r.expectedCash), money.format(r.countedCash - r.expectedCash), r.explanation ?? '—'])} />
  </Stack>;
}
