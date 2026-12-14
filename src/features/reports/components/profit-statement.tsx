import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Accordion, Badge, Button, Group, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { isCurrentSession } from '@/features/auth/api/session-scope';
import { downloadCsv } from '@/shared/api/download-csv';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { exportProfitReport } from '../api/profit-report.api';
import { profitAccessOptions, profitExportOptions } from '../api/profit-report.queries';
import type { ProfitReport } from '../api/profit-report.schema';
import { useProfitWrite } from '../hooks/use-profit-reports';
import { ProfitError } from './profit-feedback';

const statementCodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H1', 'H2', 'H3', 'H4', 'H5', 'H', 'I', 'J'] as const;
const formulas: Record<string, string> = { E: 'A + B + C − D', G: 'E − F', H: 'H1 + H2 + H3 + H4 + H5', I: 'G − H', J: 'I / E × 100' };

export function ProfitStatement({ report, accountId, manage, onNewVersion }: { report: ProfitReport; accountId: number; manage: boolean; onNewVersion: () => void }) {
  const { t, i18n } = useTranslation('profit');
  const money = useFormatMoney();
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const access = useQuery(profitAccessOptions(accountId, 'read'));
  const manageAccess = useQuery(profitAccessOptions(accountId, 'manage'));
  const check = useProfitWrite(accountId);
  const download = useMutation(profitExportOptions(client, accountId, async () => {
    const generation = client.getQueryData(sessionQuery.queryKey)?.sessionGeneration;
    const blob = await exportProfitReport(report.id);
    await downloadCsv(blob, `profit-report-${report.id}-v${report.version}.csv`, () =>
      isCurrentSession(client, accountId, generation, 'reports.read') && !client.getQueryData(profitAccessOptions(accountId, 'read').queryKey));
  }));
  if (access.data) return null;
  const missing = report.lines.filter(line => line.dataStatus === 'MISSING_DATA').map(line => line.code);
  const complete = report.dataCompleteness === 'COMPLETE' && missing.length === 0;
  const time = new Intl.DateTimeFormat(i18n.language, { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
  return <Stack>
    <Paper withBorder p="md">
      <Group justify="space-between"><Title order={2}>{t('statement')} · v{report.version}</Title><Badge color={report.status === 'CHECKED' ? 'success' : 'warning'}>{t('statuses.' + report.status)}</Badge></Group>
      <Text>{report.fromDate} – {report.toDate} · VND</Text>
      <Text size="sm">{t('preparedBy')}: {report.createdById ?? t('unavailable')} · {t('createdAt')}: {time.format(new Date(report.createdAt))}</Text>
      {report.checkedAt && <Text size="sm">{t('checkedBy')}: {report.reviewerId ?? t('unavailable')} · {t('checkedAt')}: {time.format(new Date(report.checkedAt))}</Text>}
      {report.notes && <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{report.notes}</Text>}
      <Text mt="sm" fw={600}>{t('outcomes.' + (report.totals.outcome ?? 'MISSING_DATA'))}</Text>
      {!complete && <Text role="status" c="warning">{t('missingCodes', { codes: missing.join(', ') })}</Text>}
      <Text mt="sm" size="sm">{t('scope')}</Text>
      <Group mt="md">
        {manage && !manageAccess.data && <>
          <Button loading={check.isPending} disabled={!complete || report.status === 'CHECKED'} onClick={() => check.mutate({ kind: 'check', id: report.id })}>{t('check')}</Button>
          <Button variant="default" onClick={onNewVersion}>{t('newVersion')}</Button>
        </>}
        <Button variant="light" loading={download.isPending} onClick={() => download.mutate()}>{t('export')}</Button>
        {session.data?.permissions.includes('expenses.manage') && <Button variant="subtle" component={Link} href="/portal/expenses">{t('openExpenses')}</Button>}
      </Group>
      {check.error && <ProfitError error={check.error} />}{download.error && <ProfitError error={download.error} />}
      {manageAccess.data && <Text role="alert">{t('manageDenied')}</Text>}
    </Paper>
    <Paper withBorder p="md"><Table.ScrollContainer minWidth={750}><Table aria-label={t('statement')}>
      <Table.Thead><Table.Tr>{['code', 'indicator', 'formula', 'amount', 'dataStatus'].map(column => <Table.Th key={column} ta={column === 'amount' ? 'right' : undefined}>{t(column)}</Table.Th>)}</Table.Tr></Table.Thead>
      <Table.Tbody>{statementCodes.map(code => {
        const line = report.lines.find(value => value.code === code);
        const amount = line ? line.amount : report.totals[code as 'E' | 'G' | 'H' | 'I' | 'J'];
        const status = line?.dataStatus ?? (amount === null ? code === 'J' && report.totals.E !== null && report.totals.I !== null ? 'UNDEFINED' : 'MISSING_DATA' : 'AVAILABLE');
        return <Table.Tr key={code}><Table.Td fw={line ? undefined : 600}>{code}</Table.Td><Table.Td>{t('lines.' + code)}</Table.Td><Table.Td>{formulas[code] ?? t('sourceFacts')}</Table.Td>
          <Table.Td ta="right">{amount === null ? t(status === 'UNDEFINED' ? 'undefined' : 'unavailable') : code === 'J' ? new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(amount) + '%' : money(amount)}</Table.Td>
          <Table.Td><Badge color={status === 'MISSING_DATA' ? 'warning' : status === 'NO_ACTIVITY' ? 'info' : 'neutral'}>{t('dataStatuses.' + status)}</Badge></Table.Td>
        </Table.Tr>;
      })}</Table.Tbody>
    </Table></Table.ScrollContainer></Paper>
    <SavedEvidence report={report} />
  </Stack>;
}

function SavedEvidence({ report }: { report: ProfitReport }) {
  const { t } = useTranslation('profit');
  const money = useFormatMoney();
  return <Paper withBorder p="md"><Title order={3} mb="sm">{t('evidence')}</Title>
    <Text size="sm" c="dimmed" mb="sm">{t('snapshotHint')}</Text>
    <Accordion>{report.lines.map(line => {
      const evidence = line.expenseEvidence ?? line.revenueEvidence;
      return <Accordion.Item value={line.code} key={line.code}>
        <Accordion.Control>{line.code} · {t('lines.' + line.code)}</Accordion.Control>
        <Accordion.Panel><Stack gap="xs">
          <Text>{t('confirmedBy')}: {evidence?.confirmedById ?? t('notConfirmed')}</Text>
          {line.notes && <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{line.notes}</Text>}
          {line.expenseEvidence?.entries.length ? <Table.ScrollContainer minWidth={700}><Table aria-label={t('expenseEvidence', { code: line.code })}>
            <Table.Thead><Table.Tr>{['sourceId', 'revision', 'amount', 'occurredOn', 'allocationEndsOn', 'receivedOn', 'reference'].map(field => <Table.Th key={field}>{t(field)}</Table.Th>)}</Table.Tr></Table.Thead>
            <Table.Tbody>{line.expenseEvidence.entries.map(entry => <Table.Tr key={entry.id}>
              <Table.Td>{entry.sourceCode ?? entry.id}<Text size="xs">{entry.description}</Text></Table.Td><Table.Td>{entry.revision}</Table.Td><Table.Td>{money(entry.amount)}</Table.Td><Table.Td>{entry.occurredOn}</Table.Td><Table.Td>{entry.allocationEndsOn ?? t('unavailable')}</Table.Td><Table.Td>{entry.monthlyStatementReceivedOn ?? t('unavailable')}</Table.Td><Table.Td>{entry.documentNumber ?? t('unavailable')}<Text size="xs">{entry.allocationBasis}</Text></Table.Td>
            </Table.Tr>)}</Table.Tbody>
          </Table></Table.ScrollContainer> : line.revenueEvidence?.entries.length ? <Table.ScrollContainer minWidth={550}><Table aria-label={t('revenueEvidence', { code: line.code })}>
            <Table.Thead><Table.Tr>{['sourceId', 'amount', 'occurredOn', 'reference'].map(field => <Table.Th key={field}>{t(field)}</Table.Th>)}</Table.Tr></Table.Thead>
            <Table.Tbody>{line.revenueEvidence.entries.map((entry, index) => <Table.Tr key={entry.sourceId + ':' + index}><Table.Td>{entry.sourceId}</Table.Td><Table.Td>{money(entry.amount)}</Table.Td><Table.Td>{entry.occurredOn}</Table.Td><Table.Td>{entry.reference ?? t('unavailable')}</Table.Td></Table.Tr>)}</Table.Tbody>
          </Table></Table.ScrollContainer> : <Text size="sm">{t(line.dataStatus === 'NO_ACTIVITY' ? 'confirmedEmpty' : 'noEvidence')}</Text>}
        </Stack></Accordion.Panel>
      </Accordion.Item>;
    })}</Accordion>
  </Paper>;
}
