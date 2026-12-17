'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, Button, Card, Container, Group, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CafeImage } from '@/shared/ui/cafe-image';
import { ListPagination, listPageSizes, summarizeListPage } from '@/shared/ui/list-pagination';
import { validOptionalDates } from '@/shared/lib/calendar-date';
import { programListOptions } from '../api/public-programs.queries';
import { ProgramFacts } from './program-facts';

const emptyFilters = { search: '', fromDate: '', toDate: '' };
export function CatalogPage() {
  const { t } = useTranslation('publicEvents');
  const [draft, setDraft] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const valid = validOptionalDates(draft.fromDate, draft.toDate);
  const result = useQuery(programListOptions({ ...filters, page, pageSize }));
  const data = result.data;
  if (result.isSuccess && result.isFetchedAfterMount && result.fetchStatus === 'idle') {
    const lastPage = Math.max(1, result.data.pagination.totalPages);
    if (page > lastPage) setPage(lastPage);
  }

  return <Container size="lg" py="xl"><Stack gap="lg">
    <Group justify="space-between"><Title>{t('title')}</Title>
      <Button component={Link} href="/booking-lookup" variant="light">{t('bookings:lookup')}</Button></Group>
    <form onSubmit={event => { event.preventDefault(); if (valid) { setFilters({ ...draft, search: draft.search.trim() }); setPage(1); } }}>
      <Group align="end" grow>
        <TextInput label={t('search')} type="search" maxLength={150} value={draft.search}
          onChange={event => setDraft({ ...draft, search: event.currentTarget.value })} />
        {(['fromDate', 'toDate'] as const).map(field => <TextInput key={field} type="date" label={t(field)} value={draft[field]}
          error={field === 'toDate' && !valid ? t('dateError') : undefined}
          onChange={event => setDraft({ ...draft, [field]: event.currentTarget.value })} />)}
      </Group>
      <Group mt="sm"><Button type="submit" disabled={!valid}>{t('apply')}</Button>
        <Button variant="subtle" onClick={() => { setFilters(emptyFilters); setDraft(emptyFilters); setPage(1); }}>{t('clear')}</Button></Group>
    </form>
    {result.isPending && <Text role="status">{t('loading')}</Text>}
    {result.isError && <Alert color="error" role="alert">{t('readError')} <Button variant="subtle" onClick={() => void result.refetch()}>{t('retry')}</Button></Alert>}
    {data && !result.isError && <>
      {data.items.length === 0 && <Text role="status">{t('empty')}</Text>}
      <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>{data.items.map(program =>
        <Card key={program.id} withBorder>
          <Card.Section><CafeImage src={program.coverImageUrl} alt="" ratio="16 / 9" /></Card.Section>
          <Stack gap="sm" pt="md"><Title order={2} size="h3"><Link href={'/events/' + program.id}>{program.name}</Link></Title>
            <ProgramFacts program={program} /></Stack>
        </Card>)}</SimpleGrid>
      <ListPagination label={t('title')} summary={summarizeListPage(data.pagination, data.items.length)}
        pageSize={pageSize} pageSizes={listPageSizes} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
    </>}
  </Stack></Container>;
}
