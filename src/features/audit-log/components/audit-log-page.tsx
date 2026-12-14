'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Code, Drawer, Group, NativeSelect, Pagination, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { downloadCsv } from '@/shared/api/download-csv';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { PeriodFields, QueryStatus, ReportAccessDenied, ReportError, ReportPage, ReportTable } from '@/features/reports/components/report-controls';
import { cafeTimeZone, currentPeriod } from '@/features/reports/report-period';
import { exportAuditLogs } from '../api/audit-log.api';
import { auditAccessOptions, auditExportOptions } from '../api/audit-log.queries';
import { auditActions, auditParams, type AuditFilterValues } from '../api/audit-log-filters';
import { useAuditLog, useAuditLogDetail } from '../hooks/use-audit-log';

export function AuditLogPage() {
  return <ReportPage section="audit-log">{id => <AuditBrowser accountId={id} />}</ReportPage>;
}

function AuditBrowser({ accountId }: { accountId: number }) {
  const { t, i18n } = useTranslation('reports');
  const [draft, setDraft] = useState<AuditFilterValues>(() => ({ ...currentPeriod(), employeeId: '', action: '', entityType: '', entityId: '', sort: 'newest' }));
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const draftParams = auditParams(draft);
  const params = auditParams(filters);
  params?.set('page', String(page));
  params?.set('pageSize', '20');
  const search = params?.toString() ?? '';
  const query = useAuditLog(accountId, search, params !== null);
  const client = useQueryClient();
  const download = useMutation(auditExportOptions(client, accountId, async () => {
    const generation = client.getQueryData(sessionQuery.queryKey)?.sessionGeneration;
    const blob = await exportAuditLogs(search);
    await downloadCsv(blob, 'audit-logs.csv', () => {
      const current = client.getQueryData(sessionQuery.queryKey);
      return Boolean(generation && current?.id === accountId && current.sessionGeneration === generation
        && current.permissions.includes('audit.read') && !client.getQueryData(auditAccessOptions(accountId).queryKey));
    });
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
      if (!draftParams) return;
      setFilters(draft);
      setPage(1);
      setSelected(null);
    }}>
      <Group align="end">
        <PeriodFields {...draft} optional onChange={(key, value) => setDraft({ ...draft, [key]: value })} />
        {(['employeeId', 'entityType', 'entityId'] as const).map(key => <TextInput key={key} inputMode={key === 'entityType' ? undefined : 'numeric'} label={t(key)} value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />)}
        <NativeSelect label={t('action')} value={draft.action} data={[{ value: '', label: t('ALL') }, ...auditActions.map(value => ({ value, label: t('actions.' + value) }))]} onChange={event => setDraft({ ...draft, action: event.target.value })} />
        <NativeSelect label={t('sort')} value={draft.sort} data={['newest', 'oldest'].map(value => ({ value, label: t(value) }))} onChange={event => setDraft({ ...draft, sort: event.target.value as AuditFilterValues['sort'] })} />
        <Button type="submit" disabled={!draftParams}>{t('apply')}</Button>
      </Group>
      <Text size="sm" c="dimmed" mt="xs">{t('optionalDates')}</Text>
      {!draftParams && <Text role="alert">{t('invalidAuditFilters')}</Text>}
    </form>
    <Group mt="md" justify="space-between">
      <Group>
        <Button variant="default" loading={query.isFetching} disabled={!params} onClick={() => query.refetch()}>{t('refresh')}</Button>
        <Button variant="light" loading={download.isPending} disabled={!params} onClick={() => download.mutate()}>{t('export')} CSV</Button>
      </Group>
      {query.data && <Text size="sm">{t('matchingRecords', { count: query.data.pagination.totalItems })}</Text>}
    </Group>
    {download.isError && <ReportError error={download.error} fallback="exportError" />}
    {params && (!query.data ? <QueryStatus failed={query.isError} error={query.error} retry={() => query.refetch()} /> : <>
      {query.isError && <QueryStatus failed refresh error={query.error} retry={() => query.refetch()} />}
      <ReportTable title={t('common:portal.sections.audit-log')} columns={['occurredAt', 'actor', 'action', 'entityType', 'entityId', 'details']}
        rows={query.data.items.map(entry => [
          date.format(new Date(entry.createdAt)), entry.actor?.fullName ?? '—', t('actions.' + entry.action, { defaultValue: entry.action }), entry.entityType ?? '—',
          entry.entityId ?? '—', <Button key={entry.id} variant="subtle" onClick={() => setSelected(entry.id)}>{t('details')}</Button>,
        ])} />
      {(total ?? 0) > 1 && <Pagination aria-label={t('auditPages')} total={total!} value={page} onChange={value => { setPage(value); setSelected(null); }} />}
    </>)}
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
  if (!entry) return <QueryStatus failed={query.isError} error={query.error} retry={() => query.refetch()} />;
  const date = new Intl.DateTimeFormat(i18n.language, { timeZone: cafeTimeZone, dateStyle: 'short', timeStyle: 'medium' });
  const { before, after, ...other } = entry.details ?? {};
  return <Stack>
    {query.isError && <QueryStatus failed refresh error={query.error} retry={() => query.refetch()} />}
    <Text fw={600}>{t('actions.' + entry.action, { defaultValue: entry.action })}</Text><Text>{entry.actor?.fullName ?? '—'} · {date.format(new Date(entry.createdAt))}</Text>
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
