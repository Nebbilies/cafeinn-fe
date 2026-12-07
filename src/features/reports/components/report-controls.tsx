'use client';

import type { ReactNode } from 'react';
import { Button, Group, Paper, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { canAccessSection } from '@/features/portal/portal-navigation';

export function ReportPage({ section, children }: { section: 'revenue' | 'audit-log'; children: (accountId: number) => ReactNode }) {
  const { t } = useTranslation();
  const session = useQuery(sessionQuery);
  if (!session.data || !canAccessSection(session.data, section)) return <Text role="alert">{t('auth.errors.FORBIDDEN')}</Text>;
  return <>
    <PortalPageHeader title={t('portal.sections.' + section)} />
    <Stack p="md" key={session.data.id}>{children(session.data.id)}</Stack>
  </>;
}

export function PeriodFields({ from, to, onChange }: { from: string; to: string; onChange: (key: 'from' | 'to', value: string) => void }) {
  const { t } = useTranslation('reports');
  return <>
    <TextInput required type="datetime-local" label={t('from')} description={t('zone')} value={from} onChange={e => onChange('from', e.target.value)} />
    <TextInput required type="datetime-local" label={t('to')} description={t('zone')} value={to} onChange={e => onChange('to', e.target.value)} />
  </>;
}

export function ReportTable({ title, columns, rows }: { title: string; columns: string[]; rows: ReactNode[][] }) {
  const { t } = useTranslation('reports');
  return <Paper p="md" withBorder>
    <Title order={3} mb="sm">{title}</Title>
    {rows.length ? <Table.ScrollContainer minWidth={450}><Table aria-label={title}>
      <Table.Thead><Table.Tr>{columns.map(column => <Table.Th key={column}>{t(column)}</Table.Th>)}</Table.Tr></Table.Thead>
      <Table.Tbody>{rows.map((row, i) => <Table.Tr key={i}>{row.map((cell, j) => <Table.Td key={columns[j]}>{cell}</Table.Td>)}</Table.Tr>)}</Table.Tbody>
    </Table></Table.ScrollContainer> : <Text c="dimmed">{t('empty')}</Text>}
  </Paper>;
}

export function QueryStatus({ failed, retry, refresh = false }: { failed: boolean; retry: () => void; refresh?: boolean }) {
  const { t } = useTranslation();
  if (!failed) return <Text role="status">{t('auth.loading')}</Text>;
  return <Group><Text role="alert">{t(refresh ? 'reports:refreshError' : 'reports:error')}</Text><Button variant="light" onClick={retry}>{t('auth.retry')}</Button></Group>;
}

export function ReportAccessDenied({ retry, pending }: { retry: () => void; pending: boolean }) {
  const { t } = useTranslation();
  return <Group>
    <Text role="alert">{t('auth.errors.FORBIDDEN')}</Text>
    <Button variant="light" loading={pending} onClick={retry}>{t('auth.retry')}</Button>
  </Group>;
}
