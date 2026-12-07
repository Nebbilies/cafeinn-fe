'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Group, NativeSelect, Paper, SimpleGrid, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { handleAccessError } from '@/shared/api/query-access';
import { downloadRevenue, readReport } from '../api/report.api';
import { reportAccessOptions } from '../api/report.queries';
import { metricsSchema, revenueSchema } from '../api/report.schema';
import { useReport } from '../hooks/use-report';
import { cafeTimeZone, currentPeriod, periodParams } from '../report-period';
import { PeriodFields, QueryStatus, ReportAccessDenied, ReportPage, ReportTable } from './report-controls';

export function RevenuePage() {
  return <ReportPage section="revenue">{id => <RevenueBrowser accountId={id} />}</ReportPage>;
}

function RevenueBrowser({ accountId }: { accountId: number }) {
  const { t } = useTranslation('reports');
  const [tab, setTab] = useState<string | null>('cash');
  const [period, setPeriod] = useState(currentPeriod);
  const [groupBy, setGroupBy] = useState('DAY');
  const [method, setMethod] = useState('ALL');
  const [shiftId, setShiftId] = useState('');
  const [programId, setProgramId] = useState('');
  const dates = periodParams(period);
  const params = new URLSearchParams(dates ?? undefined);
  params.set('method', method);
  params.set('groupBy', groupBy);
  if (shiftId.trim()) params.set('shiftId', shiftId.trim());
  if (programId.trim()) params.set('programId', programId.trim());
  const options = (keys: string[]) => keys.map(value => ({ value, label: t(value) }));
  return <Tabs value={tab} onChange={setTab}>
    <Tabs.List><Tabs.Tab value="cash">{t('cash')}</Tabs.Tab><Tabs.Tab disabled value="profit">{t('profit')}</Tabs.Tab><Tabs.Tab value="metrics">{t('metrics')}</Tabs.Tab></Tabs.List>
    <Stack mt="md">
      <Group align="end"><PeriodFields {...period} onChange={(key, value) => setPeriod({ ...period, [key]: value })} />
        {tab === 'cash' && <>
          <NativeSelect label={t('groupBy')} data={options(['DAY', 'MONTH', 'YEAR'])} value={groupBy} onChange={e => setGroupBy(e.target.value)} />
          <NativeSelect label={t('method')} data={options(['ALL', 'CASH', 'BANK_TRANSFER'])} value={method} onChange={e => setMethod(e.target.value)} />
          <TextInput label={t('shiftId')} value={shiftId} onChange={e => setShiftId(e.target.value)} />
          <TextInput label={t('programId')} value={programId} onChange={e => setProgramId(e.target.value)} />
        </>}
      </Group>
      {!dates ? <Text role="alert">{t('invalid')}</Text> : <>
        <Tabs.Panel value="cash">{tab === 'cash' && <CashReport accountId={accountId} params={params.toString()} />}</Tabs.Panel>
        <Tabs.Panel value="metrics">{tab === 'metrics' && <OperationalMetrics accountId={accountId} params={dates.toString()} />}</Tabs.Panel>
      </>}
    </Stack>
  </Tabs>;
}

type ReportProps = { accountId: number; params: string };

function CashReport({ accountId, params }: ReportProps) {
  const { t, i18n } = useTranslation('reports');
  const query = useReport(accountId, 'revenue', params, signal => readReport('/reports/revenue', params, revenueSchema, signal));
  const client = useQueryClient();
  const download = useMutation({
    mutationFn: (format: 'csv' | 'json') => downloadRevenue(params, format),
    onMutate: () => client.getQueryData(sessionQuery.queryKey),
    onError: (error, _format, session) => {
      if (!session || session !== client.getQueryData(sessionQuery.queryKey)) return;
      handleAccessError(client, ['private', 'reports', accountId], reportAccessOptions(accountId).queryKey, error);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['private', 'audit-log', accountId] }),
  });
  if (query.denied) return <ReportAccessDenied retry={() => query.refetch()} pending={query.isFetching} />;
  const data = query.data;
  if (!data) return <QueryStatus failed={query.isError} retry={() => query.refetch()} />;
  const money = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'VND' });
  const date = new Intl.DateTimeFormat(i18n.language, { timeZone: cafeTimeZone, dateStyle: 'short', timeStyle: 'short' });
  const keys = ['totalCollections', 'totalRefunds', 'netCollection', 'uniqueOrdersCount', 'averageOrderValue'] as const;
  return <Stack>
    {query.isError && <QueryStatus failed refresh retry={() => query.refetch()} />}
    <Group>{(['csv', 'json'] as const).map(format => <Button key={format} variant="light" disabled={download.isPending} onClick={() => download.mutate(format)}>{t('export')} {format.toUpperCase()}</Button>)}</Group>
    {download.isError && <Text role="alert">{t('exportError')}</Text>}
    <SimpleGrid cols={{ base: 1, sm: 2, lg: 5 }}>{keys.map(key => <Paper key={key} withBorder p="md">
      <Text size="sm">{t(key)}</Text><Text fw={600}>{key === 'uniqueOrdersCount' ? data.summary[key] : money.format(data.summary[key])}</Text>
      {key === 'netCollection' && <Text size="xs" c="dimmed">{t('netHint')}</Text>}
    </Paper>)}</SimpleGrid>
    <ReportTable title={t('sources')} columns={['source', 'totalCollections', 'totalRefunds']} rows={data.sources.map(row => [t(row.source), money.format(row.totalCollections), money.format(row.totalRefunds)])} />
    <ReportTable title={t('buckets')} columns={['period', 'totalCollections', 'totalRefunds']} rows={data.buckets.map(row => [row.period, money.format(row.totalCollections), money.format(row.totalRefunds)])} />
    <ReportTable title={t('refunds')} columns={['refundId', 'originalOrderId', 'occurredAt', 'amount']} rows={data.refunds.map(row => [row.id, row.originalOrderId, date.format(new Date(row.occurredAt)), money.format(row.amount)])} />
    <ReportTable title={t('topItems')} columns={['item', 'quantity']} rows={data.topItems.map(row => [row.name, row.quantity])} />
  </Stack>;
}

function OperationalMetrics({ accountId, params }: ReportProps) {
  const { t, i18n } = useTranslation('reports');
  const query = useReport(accountId, 'metrics', params, signal => readReport('/reports/operational-metrics', params, metricsSchema, signal));
  if (query.denied) return <ReportAccessDenied retry={() => query.refetch()} pending={query.isFetching} />;
  const data = query.data;
  if (!data) return <QueryStatus failed={query.isError} retry={() => query.refetch()} />;
  const money = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'VND' });
  const rate = new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 });
  return <Stack>
    {query.isError && <QueryStatus failed refresh retry={() => query.refetch()} />}
    <Paper withBorder p="md"><Text>{t('prep')}</Text><Text fw={600}>{data.averagePreparationMinutes?.toLocaleString(i18n.language) ?? t('empty')}</Text></Paper>
    <ReportTable title={t('events')} columns={['event', 'bookings', 'arrivals', 'noShowRate', 'revenue']} rows={data.events.map(r => [r.name, r.bookings, r.arrivals, rate.format(r.noShowRate), money.format(r.revenue)])} />
    <ReportTable title={t('roomUtilization')} columns={['room', 'slot', 'rate']} rows={data.roomUtilization.map(r => [r.room, r.slot, rate.format(r.utilizationRate)])} />
    <ReportTable title={t('artists')} columns={['artist', 'events', 'arrivals', 'revenue']} rows={data.artists.map(r => [r.name, r.events, r.attendance, money.format(r.revenue)])} />
    <ReportTable title={t('shifts')} columns={['shiftId', 'counted', 'expected', 'difference', 'explanation']} rows={data.shifts.map(r => [r.shiftId, money.format(r.countedCash), money.format(r.expectedCash), money.format(r.countedCash - r.expectedCash), r.explanation ?? '—'])} />
  </Stack>;
}
