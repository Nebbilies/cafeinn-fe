'use client';

import { useState } from 'react';
import { Button, Code, Drawer, Group, Pagination, Stack, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { PeriodFields, QueryStatus, ReportPage, ReportTable } from '@/features/reports/components/report-controls';
import { readReport } from '@/features/reports/api/report.api';
import { cafeTimeZone, currentPeriod, periodParams } from '@/features/reports/report-period';
import { auditPageSchema, type AuditEntry } from '../api/audit-log.schema';

export function AuditLogPage() {
  return <ReportPage section="audit-log">{id => <AuditBrowser accountId={id} />}</ReportPage>;
}

function AuditBrowser({ accountId }: { accountId: number }) {
  const { t, i18n } = useTranslation('reports');
  const [draft, setDraft] = useState(() => ({ ...currentPeriod(), employeeId: '', action: '', entityType: '' }));
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const params = periodParams(filters)!;
  for (const key of ['employeeId', 'action', 'entityType'] as const) {
    if (filters[key].trim()) params.set(key, filters[key].trim());
  }
  params.set('page', String(page));
  params.set('pageSize', '20');
  const search = params.toString();
  const query = useQuery({
    queryKey: ['private', 'audit-log', accountId, search],
    queryFn: ({ signal }) => readReport('/audit-logs', search, auditPageSchema, signal),
  });
  const total = query.data?.pagination.totalPages;
  if (total !== undefined && page > Math.max(1, total)) setPage(Math.max(1, total));
  const date = new Intl.DateTimeFormat(i18n.language, { timeZone: cafeTimeZone, dateStyle: 'short', timeStyle: 'medium' });
  const details = selected?.details;
  const changes = details && typeof details === 'object' && !Array.isArray(details) ? details : null;
  const hasChanges = changes && ('before' in changes || 'after' in changes || 'old' in changes || 'new' in changes);
  return <>
    <form onSubmit={event => {
      event.preventDefault();
      if (!periodParams(draft)) return;
      setFilters(draft);
      setPage(1);
    }}>
      <Group align="end">
        <PeriodFields {...draft} onChange={(key, value) => setDraft({ ...draft, [key]: value })} />
        {(['employeeId', 'action', 'entityType'] as const).map(key => <TextInput key={key} label={t(key)} value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />)}
        <Button type="submit" disabled={!periodParams(draft)}>{t('apply')}</Button>
      </Group>
      {!periodParams(draft) && <Text role="alert">{t('invalid')}</Text>}
    </form>
    {!query.data || query.isError ? <QueryStatus failed={query.isError} retry={() => query.refetch()} /> : <>
      <ReportTable title={t('common:portal.sections.audit-log')} columns={['occurredAt', 'actor', 'action', 'entityType', 'entityId', 'details']}
        rows={query.data.items.map(entry => [
          date.format(new Date(entry.createdAt)), entry.actor?.fullName ?? '—', entry.action, entry.entityType ?? '—',
          JSON.stringify(entry.entityKey), <Button key={entry.id} variant="subtle" onClick={() => setSelected(entry)}>{t('details')}</Button>,
        ])} />
      {(total ?? 0) > 1 && <Pagination total={total!} value={page} onChange={setPage} />}
    </>}
    <Drawer opened={selected !== null} onClose={() => setSelected(null)} position="right" title={t('details')} closeButtonProps={{ 'aria-label': t('common:auth.closeDialog') }}>
      {selected && <Stack>
        <Text fw={600}>{selected.action}</Text><Text>{selected.actor?.fullName ?? '—'} · {date.format(new Date(selected.createdAt))}</Text>
        <Text>{selected.entityType} {JSON.stringify(selected.entityKey)}</Text>
        {hasChanges ? (['before', 'after'] as const).map(key => {
          const value = key in changes ? changes[key] : changes[key === 'before' ? 'old' : 'new'];
          return <div key={key}><Text fw={600}>{t(key)}</Text><Code block>{JSON.stringify(value, null, 2) ?? '—'}</Code></div>;
        }) : <Code block>{JSON.stringify(details, null, 2)}</Code>}
      </Stack>}
    </Drawer>
  </>;
}
