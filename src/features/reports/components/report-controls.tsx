'use client';

import type { ReactNode } from 'react';
import { Button, Group, Paper, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { canAccessSection } from '@/features/portal/portal-navigation';
import { ApiError } from '@/shared/api/api-error';
import tableStyles from '@/shared/ui/data-table.module.css';

export function ReportPage({ section, children }: { section: 'revenue' | 'audit-log'; children: (accountId: number) => ReactNode }) {
  const { t } = useTranslation();
  const session = useQuery(sessionQuery);
  if (!session.data || !canAccessSection(session.data, section)) return <Text role="alert">{t('auth.errors.FORBIDDEN')}</Text>;
  return <>
    <PortalPageHeader title={t('portal.sections.' + section)} />
    <Stack p="md" key={session.data.sessionGeneration}>{children(session.data.id)}</Stack>
  </>;
}

export function PeriodFields({ from, to, onChange, optional = false }: {
  from: string; to: string; onChange: (key: 'from' | 'to', value: string) => void; optional?: boolean;
}) {
  const { t } = useTranslation('reports');
  return <>
    <TextInput required={!optional} type="datetime-local" label={t('from')} description={t('zone')} value={from} onChange={e => onChange('from', e.target.value)} />
    <TextInput required={!optional} type="datetime-local" label={t('to')} description={t('zone')} value={to} onChange={e => onChange('to', e.target.value)} />
  </>;
}

export function ReportTable({ title, columns, rows, description, numericColumns = [] }: {
  title: string; columns: string[]; rows: ReactNode[][]; description?: string; numericColumns?: string[];
}) {
  const { t } = useTranslation('reports');
  return <Paper p="md" withBorder>
    <Title order={3} mb="sm">{title}</Title>
    {description && <Text size="sm" c="dimmed" mb="md">{description}</Text>}
    {rows.length ? <Table.ScrollContainer minWidth={450} type="native" className={tableStyles.scroll}><Table stickyHeader tabularNums className={tableStyles.table} aria-label={title}>
      <Table.Thead><Table.Tr>{columns.map(column => <Table.Th key={column} ta={numericColumns.includes(column) ? 'right' : undefined}>{t(column)}</Table.Th>)}</Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((row, i) => <Table.Tr key={i}>{row.map((cell, j) => <Table.Td key={columns[j]} ta={numericColumns.includes(columns[j]) ? 'right' : undefined}>{cell}</Table.Td>)}</Table.Tr>)}</Table.Tbody>
    </Table></Table.ScrollContainer> : <Text c="dimmed">{t('empty')}</Text>}
  </Paper>;
}

export function QueryStatus({ failed, retry, refresh = false, error }: { failed: boolean; retry: () => void; refresh?: boolean; error?: unknown }) {
  const { t } = useTranslation();
  if (!failed) return <Text role="status">{t('auth.loading')}</Text>;
  return <Group><ReportError error={error} fallback={refresh ? 'refreshError' : 'error'} /><Button variant="light" onClick={retry}>{t('auth.retry')}</Button></Group>;
}

const reportErrorCodes = new Set(['INVALID_INPUT', 'COLLECTION_REPORT_TOO_LARGE', 'OPERATIONAL_METRICS_TOO_LARGE', 'AUDIT_EXPORT_TOO_LARGE', 'AUDIT_LOG_NOT_FOUND']);

export function ReportError({ error, fallback }: { error: unknown; fallback: 'error' | 'refreshError' | 'exportError' }) {
  const { t } = useTranslation('reports');
  const key = error instanceof ApiError && reportErrorCodes.has(error.code) ? 'errors.' + error.code : fallback;
  return <Text role="alert">{t(key)}</Text>;
}

export function ReportEvidence({ status, issues = [], itemEvidence = false }: { status: string; issues?: string[]; itemEvidence?: boolean }) {
  const { t } = useTranslation('reports');
  if (status === 'COMPLETE') return null;
  return <Paper withBorder p="md" role="status">
    <Text fw={600}>{t(status === 'FILTERED_OUT' ? 'itemsFilteredOut' : itemEvidence ? 'itemEvidenceMissing' : 'missingEvidence')}</Text>
    {issues.map(issue => <Text key={issue} size="sm">{t('issues.' + issue, { defaultValue: t('missingEvidence') })}</Text>)}
  </Paper>;
}

export function ReportAccessDenied({ retry, pending }: { retry: () => void; pending: boolean }) {
  const { t } = useTranslation();
  return <Group>
    <Text role="alert">{t('auth.errors.FORBIDDEN')}</Text>
    <Button variant="light" loading={pending} onClick={retry}>{t('auth.retry')}</Button>
  </Group>;
}
