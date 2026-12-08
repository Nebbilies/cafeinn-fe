'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Code, Drawer, Group, NativeSelect, Pagination, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { downloadCsv } from '@/shared/api/download-csv';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { PeriodFields, QueryStatus, ReportAccessDenied, ReportError, ReportPage, ReportTable } from '@/features/reports/components/report-controls';
import { cafeTimeZone, currentPeriod, periodParams } from '@/features/reports/report-period';
import { exportAuditLogs } from '../api/audit-log.api';
import { auditExportOptions } from '../api/audit-log.queries';
import { useAuditLog, useAuditLogDetail } from '../hooks/use-audit-log';

export function AuditLogPage() {
  return <ReportPage section="audit-log">{id => <AuditBrowser accountId={id} />}</ReportPage>;
}

function AuditBrowser({ accountId }: { accountId: number }) {
  const { t, i18n } = useTranslation('reports');
  const [draft, setDraft] = useState(() => ({ ...currentPeriod(), employeeId: '', action: '', entityType: '', entityId: '', sort: 'newest' }));
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const params = periodParams(filters)!;
  for (const key of ['employeeId', 'action', 'entityType', 'entityId', 'sort'] as const) {
    if (filters[key].trim()) params.set(key, filters[key].trim());
  }
  params.set('page', String(page));
  params.set('pageSize', '20');
  const search = params.toString();
  const query = useAuditLog(accountId, search);
  const client = useQueryClient();
  const download = useMutation(auditExportOptions(client, accountId, async () => {
    const generation = client.getQueryData(sessionQuery.queryKey)?.sessionGeneration;
    const blob = await exportAuditLogs(search);
    if (!generation || generation !== client.getQueryData(sessionQuery.queryKey)?.sessionGeneration) return;
    await downloadCsv(blob, 'audit-logs.csv');
  }));
  if (query.denied) {
    if (selected !== null) setSelected(null);
    return <ReportAccessDenied retry={() => query.refetch()} pending={query.isFetching} />;
  }
  const total = query.data?.pagination.totalPages;
  if (total !== undefined && page > Math.max(1, total)) setPage(Math.max(1, total));
  const date = new Intl.DateTimeFormat(i18n.language, { timeZone: cafeTimeZone, dateStyle: 'short', timeStyle: 'medium' });
  return <>
    <form onSubmit={event => {
      event.preventDefault();
      if (!periodParams(draft)) return;
      setFilters(draft);
      setPage(1);
      setSelected(null);
    }}>
      <Group align="end">
        <PeriodFields {...draft} onChange={(key, value) => setDraft({ ...draft, [key]: value })} />
        {(['employeeId', 'action', 'entityType', 'entityId'] as const).map(key => <TextInput key={key} label={t(key)} value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />)}
        <NativeSelect label={t('sort')} value={draft.sort} data={['newest', 'oldest'].map(value => ({ value, label: t(value) }))} onChange={event => setDraft({ ...draft, sort: event.target.value })} />
        <Button type="submit" disabled={!periodParams(draft)}>{t('apply')}</Button>
      </Group>
      {!periodParams(draft) && <Text role="alert">{t('invalid')}</Text>}
    </form>
    <Group mt="md"><Button variant="light" loading={download.isPending} onClick={() => download.mutate()}>{t('export')} CSV</Button></Group>
    {download.isError && <ReportError error={download.error} fallback="exportError" />}
    {!query.data || query.isError ? <QueryStatus failed={query.isError} error={query.error} retry={() => query.refetch()} /> : <>
      <ReportTable title={t('common:portal.sections.audit-log')} columns={['occurredAt', 'actor', 'action', 'entityType', 'entityId', 'details']}
        rows={query.data.items.map(entry => [
          date.format(new Date(entry.createdAt)), entry.actor?.fullName ?? '—', entry.action, entry.entityType ?? '—',
          entry.entityId ?? '—', <Button key={entry.id} variant="subtle" onClick={() => setSelected(entry.id)}>{t('details')}</Button>,
        ])} />
      {(total ?? 0) > 1 && <Pagination total={total!} value={page} onChange={value => { setPage(value); setSelected(null); }} />}
    </>}
    <Drawer opened={selected !== null} onClose={() => setSelected(null)} position="right" title={t('details')} closeButtonProps={{ 'aria-label': t('common:auth.closeDialog') }}>
      {selected !== null && <AuditDetails key={selected} accountId={accountId} id={selected} />}
    </Drawer>
  </>;
}

function AuditDetails({ accountId, id }: { accountId: number; id: string }) {
  const { t, i18n } = useTranslation('reports');
  const query = useAuditLogDetail(accountId, id);
  if (query.denied) return null;
  const entry = query.data;
  if (!entry || query.isError) return <QueryStatus failed={query.isError} error={query.error} retry={() => query.refetch()} />;
  const date = new Intl.DateTimeFormat(i18n.language, { timeZone: cafeTimeZone, dateStyle: 'short', timeStyle: 'medium' });
  const { before, after, ...other } = entry.details ?? {};
  return <Stack>
    <Text fw={600}>{entry.action}</Text><Text>{entry.actor?.fullName ?? '—'} · {date.format(new Date(entry.createdAt))}</Text>
    <Text>{entry.entityType} {entry.entityId}</Text>
    {(before !== undefined || after !== undefined) && ([['before', before], ['after', after]] as const).map(([key, value]) => <div key={key}>
      <Text fw={600}>{t(key)}</Text><Code block>{JSON.stringify(value, null, 2) ?? '—'}</Code>
    </div>)}
    {Object.keys(other).length > 0 && <Code block>{JSON.stringify(other, null, 2)}</Code>}
    {entry.details === null && <Text c="dimmed">{t('noDetails')}</Text>}
    <Text fw={600}>{t('related')}</Text>
    {(['orderIds', 'transactionIds', 'shiftIds'] as const).map(key => <Text key={key}>{t(key)}: {entry.related[key].join(', ') || '—'}</Text>)}
  </Stack>;
}
