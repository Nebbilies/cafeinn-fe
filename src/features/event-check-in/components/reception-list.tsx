import { useState } from 'react';
import { Alert, Button, Group, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { ListPagination, listPageSizes, summarizeListPage } from '@/shared/ui/list-pagination';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import type { paginationSchema } from '@/shared/api/pagination.schema';
import type { z } from 'zod';
import classes from './reception.module.css';

export function ReadState({ query }: { query: { isPending: boolean; isPaused: boolean; isError: boolean; error: unknown; refetch: () => unknown } }) {
  const { t } = useTranslation('admissions');
  if (query.isError || query.isPaused) return <Alert color="error" role="alert">
    {t(query.isPaused ? 'offline' : query.error instanceof ApiError ? ['errors.' + query.error.code, 'readError'] : 'readError')}
    <Button variant="subtle" onClick={() => void query.refetch()}>{t('retry')}</Button></Alert>;
  return query.isPending ? <Text role="status">{t('loading')}</Text> : null;
}

export function useReceptionList() {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(10);
  const [search, setSearch] = useState('');
  return { page, size, search, setPage,
    changeSize: (value: number) => { setSize(value); setPage(1); },
    find: (value: string) => { setSearch(value); setPage(1); } };
}
export function SearchForm({ label, onSearch, initialSearch = '' }: { label: string; onSearch: (value: string) => void; initialSearch?: string }) {
  const { t } = useTranslation('admissions');
  const [draft, setDraft] = useState(initialSearch);
  return <form onSubmit={event => { event.preventDefault(); onSearch(draft.trim()); }}>
    <Group className={classes.search} align="end"><TextInput label={label} type="search" maxLength={100} value={draft}
      leftSection={<CafeIcon name="search" />}
      onChange={event => setDraft(event.currentTarget.value)} /><Button type="submit" variant="light">{t('search')}</Button></Group>
  </form>;
}
export function ReceptionPagination({ list, result, label }: {
  list: ReturnType<typeof useReceptionList>; label: string;
  result: { items: unknown[]; pagination: z.infer<typeof paginationSchema> };
}) {
  return <ListPagination label={label} summary={summarizeListPage(result.pagination, result.items.length)}
    pageSize={list.size} onPageSizeChange={list.changeSize} pageSizes={listPageSizes} onPageChange={list.setPage} />;
}
