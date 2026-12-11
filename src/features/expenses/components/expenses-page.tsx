'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Group, NativeSelect, Paper, Stack, Table, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { ListPagination } from '@/shared/ui/list-pagination';
import { expenseCategories, expenseFiltersSchema, type ExpenseFilters } from '../api/expenses.schema';
import { useExpenses } from '../hooks/use-expenses';
import { ExpenseDialog, type ExpenseDialogState } from './expense-dialog';
import { ExpenseDenied, ExpenseError } from './expense-feedback';

const pageSizes = [10, 25, 50] as const;
export function ExpensesPage() {
  const session = useQuery(sessionQuery);
  const { t } = useTranslation();
  if (!session.data) return <Text role="status">{t('auth.loading')}</Text>;
  if (!session.data.permissions.includes('expenses.manage')) return <Text role="alert">{t('auth.errors.FORBIDDEN')}</Text>;
  return <ExpenseBrowser key={session.data.sessionGeneration} accountId={session.data.id} />;
}

function ExpenseBrowser({ accountId }: { accountId: number }) {
  const { t } = useTranslation('expenses');
  const money = useFormatMoney();
  const [filters, setFilters] = useState<ExpenseFilters>({ fromDate: '', toDate: '', category: '', status: 'active', sort: 'occurredOn.desc', page: 1, pageSize: 10 });
  const [dialog, setDialog] = useState<ExpenseDialogState | null>(null);
  const [saved, setSaved] = useState(false);
  const query = useExpenses(accountId, filters);
  const valid = expenseFiltersSchema.safeParse(filters).success;
  const lastPage = Math.max(1, query.data?.pagination.totalPages ?? filters.page);
  const outside = filters.page > lastPage;
  if (outside && query.isSuccess && query.isFetchedAfterMount && query.fetchStatus === 'idle') setFilters({ ...filters, page: lastPage });
  const data = outside || !valid ? undefined : query.data;
  function filter(changes: Partial<ExpenseFilters>) { setFilters(value => ({ ...value, ...changes, page: 1 })); }
  function open(next: ExpenseDialogState) { setSaved(false); setDialog(next); }
  return <>
    <PortalPageHeader title={t('title')} actions={!query.denied && <Button onClick={() => open({ kind: 'create' })}>{t('create')}</Button>} />
    <Stack p="md">
      {query.denied ? <ExpenseDenied retry={() => query.refetch()} pending={query.isFetching} /> : <>
        <Paper withBorder p="md">
          <Group align="end">
            <TextInput type="date" label={t('fromDate')} value={filters.fromDate} onChange={event => filter({ fromDate: event.target.value })} />
            <TextInput type="date" label={t('toDate')} value={filters.toDate} onChange={event => filter({ toDate: event.target.value })} />
            <NativeSelect label={t('category')} value={filters.category} onChange={event => filter({ category: event.target.value as ExpenseFilters['category'] })} data={[{ value: '', label: t('allCategories') }, ...expenseCategories.map(value => ({ value, label: t('categories.' + value) }))]} />
            <NativeSelect label={t('status')} value={filters.status} onChange={event => filter({ status: event.target.value as ExpenseFilters['status'] })} data={['active', 'voided', 'all'].map(value => ({ value, label: t(value) }))} />
            <NativeSelect label={t('sort')} value={filters.sort} onChange={event => filter({ sort: event.target.value as ExpenseFilters['sort'] })} data={[{ value: 'occurredOn.desc', label: t('newest') }, { value: 'occurredOn.asc', label: t('oldest') }]} />
            <Button variant="default" loading={query.isFetching} disabled={!valid} onClick={() => query.refetch()}>{t('refresh')}</Button>
          </Group>
          <Text size="sm" c="dimmed" mt="sm">{t('filterHint')}</Text>
        </Paper>
        {!valid && <Text role="alert" c="error">{t('invalidPeriod')}</Text>}
        {saved && <Text role="status">{t('saved')}</Text>}
        {query.error && <ExpenseError error={query.error} />}
        {valid && !data && !query.error && <Text role="status">{t('loading')}</Text>}
        {data && <Paper withBorder p="md" aria-busy={query.isFetching}>
          {data.items.length ? <Table.ScrollContainer minWidth={850}><Table aria-label={t('table')}>
            <Table.Thead><Table.Tr>{['sourceCode', 'category', 'occurredOn', 'amount', 'status', 'actions'].map(field => <Table.Th key={field} ta={field === 'amount' ? 'right' : undefined}>{t(field)}</Table.Th>)}</Table.Tr></Table.Thead>
            <Table.Tbody>{data.items.map(expense => <Table.Tr key={expense.id}>
              <Table.Td><Text size="sm">{expense.sourceCode ?? t('legacy')}</Text><Text size="xs" c="dimmed">{expense.documentNumber ?? expense.description}</Text></Table.Td>
              <Table.Td>{t('categories.' + expense.category)}</Table.Td><Table.Td>{expense.occurredOn}</Table.Td>
              <Table.Td ta="right">{money(expense.amount)}</Table.Td><Table.Td><Badge color={expense.voidedAt ? 'neutral' : 'success'}>{t(expense.voidedAt ? 'voided' : 'active')}</Badge></Table.Td>
              <Table.Td><Group gap="xs"><Button size="xs" variant="subtle" onClick={() => open({ kind: 'view', id: expense.id })}>{t('view')}</Button>{!expense.voidedAt && <>
                <Button size="xs" variant="light" onClick={() => open({ kind: 'correct', id: expense.id })}>{t('correct')}</Button>
                <Button size="xs" variant="subtle" color="error" onClick={() => open({ kind: 'cancel', id: expense.id })}>{t('cancel')}</Button>
              </>}</Group></Table.Td>
            </Table.Tr>)}</Table.Tbody>
          </Table></Table.ScrollContainer> : <Text>{t('empty')}</Text>}
          <ListPagination label={t('pages')} pageSize={filters.pageSize} pageSizes={pageSizes} summary={{ page: filters.page, pageCount: lastPage, total: data.pagination.totalItems, start: data.pagination.totalItems ? (filters.page - 1) * filters.pageSize + 1 : 0, end: Math.min(filters.page * filters.pageSize, data.pagination.totalItems) }} onPageChange={page => setFilters({ ...filters, page })} onPageSizeChange={pageSize => filter({ pageSize })} />
        </Paper>}
        {dialog && <ExpenseDialog key={dialog.kind + ('id' in dialog ? dialog.id : '')} state={dialog} accountId={accountId} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setSaved(true); }} />}
      </>}
    </Stack>
  </>;
}
