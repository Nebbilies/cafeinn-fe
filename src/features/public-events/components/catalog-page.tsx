'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Container, Group, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { CafeImage } from '@/shared/ui/cafe-image';
import { ListPagination, listPageSizes, summarizeListPage } from '@/shared/ui/list-pagination';
import { MAX_PROGRAM_DATE, MIN_PROGRAM_DATE } from '@/shared/lib/program-date';
import type { ProgramFilters } from '../api/public-programs.api';
import { programListOptions } from '../api/public-programs.queries';
import { emptyEventFilters, eventHref, maxEventSearchLength, readEventFilters, validEventDate } from '../public-event-filters';
import { ProgramFacts, ProgramWhen } from './program-facts';
import classes from './public-events.module.css';

type Criteria = typeof emptyEventFilters;

function EventFilters({ applied, onChange }: { applied: Criteria; onChange: (value: Criteria) => void }) {
  const { t } = useTranslation('publicEvents');
  const appliedKey = JSON.stringify(applied);
  const [editor, setEditor] = useState({ appliedKey, draft: applied });
  if (editor.appliedKey !== appliedKey) setEditor({ appliedKey, draft: applied });
  const { draft } = editor;
  const setDraft = (value: Criteria) => setEditor({ appliedKey, draft: value });
  const fromValid = validEventDate(draft.fromDate);
  const toValid = validEventDate(draft.toDate);
  const ordered = !draft.fromDate || !draft.toDate || draft.fromDate <= draft.toDate;
  const valid = fromValid && toValid && ordered;
  const dateErrors = {
    fromDate: fromValid ? undefined : t('dateLimit'),
    toDate: !toValid ? t('dateLimit') : fromValid && !ordered ? t('dateError') : undefined,
  };

  return (
    <form onSubmit={event => {
      event.preventDefault();
      if (valid) onChange({ ...draft, search: draft.search.trim() });
    }}>
      <div className={classes.filters}>
        <TextInput className={classes.search} label={t('search')} type="search" maxLength={maxEventSearchLength}
          leftSection={<CafeIcon name="search" />} value={draft.search}
          onChange={event => setDraft({ ...draft, search: event.currentTarget.value })} />
        {(['fromDate', 'toDate'] as const).map(field => (
          <TextInput key={field} type="date" label={t(field)} min={MIN_PROGRAM_DATE} max={MAX_PROGRAM_DATE}
            error={dateErrors[field]} value={draft[field]}
            onChange={event => setDraft({ ...draft, [field]: event.currentTarget.value })} />
        ))}
      </div>
      <Group mt="sm" gap="sm">
        <Button type="submit" className={classes.filterAction} disabled={!valid}>{t('apply')}</Button>
        <Button type="button" variant="subtle" className={classes.filterAction} onClick={() => {
          setDraft(emptyEventFilters);
          onChange(emptyEventFilters);
        }}>{t('clear')}</Button>
      </Group>
    </form>
  );
}

function changePage(next: ProgramFilters) {
  const href = eventHref(next);
  if (href !== window.location.pathname + window.location.search) window.history.pushState(null, '', href);
}

export function CatalogPage() {
  const { t } = useTranslation('publicEvents');
  const params = useSearchParams();
  const filters = useMemo(() => readEventFilters(params), [params]);
  const { search, fromDate, toDate } = filters;
  const result = useQuery(programListOptions(filters));
  const data = result.data;
  const lastPage = result.isSuccess && result.isFetchedAfterMount && result.fetchStatus === 'idle'
    ? Math.max(1, result.data.pagination.totalPages)
    : null;

  useEffect(() => {
    if (lastPage !== null && filters.page > lastPage) {
      window.history.replaceState(null, '', eventHref({ ...filters, page: lastPage }));
    }
  }, [filters, lastPage]);

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <Group justify="space-between">
          <Title>{t('title')}</Title>
          <Button component={Link} href="/booking-lookup" variant="light">{t('bookings:lookup')}</Button>
        </Group>
        <EventFilters applied={{ search, fromDate, toDate }}
          onChange={criteria => changePage({ ...filters, ...criteria, page: 1 })} />
        {result.isPending && <Text role="status">{t('loading')}</Text>}
        {result.isError && (
          <Alert color="error" role="alert">
            <Group justify="space-between" gap="xs">
              <Text fz="sm">{t('readError')}</Text>
              <Button variant="subtle" className={classes.filterAction} onClick={() => void result.refetch()}>{t('retry')}</Button>
            </Group>
          </Alert>
        )}
        {data && !result.isError && (
          <>
            {data.items.length ? (
              <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="lg">
                {data.items.map(program => (
                  <Card component="article" key={program.id} withBorder padding="md" className={classes.eventCard}>
                    <Card.Section><CafeImage src={program.coverImageUrl} alt="" ratio="16 / 9" /></Card.Section>
                    <Stack gap="xs" pt="md" className={classes.cardBody}>
                      <Text fz="sm" c="dimmed">{t(program.kind)}</Text>
                      <Title order={2} size="h3">
                        <Link className={classes.cardLink} href={eventHref(filters, program.id)}>{program.name}</Link>
                      </Title>
                      <ProgramWhen startsAt={program.startsAt} endsAt={program.endsAt} />
                      {!!program.artistNames?.length && <Text fz="sm" fw={600}>{program.artistNames.join(', ')}</Text>}
                    </Stack>
                    <ProgramFacts program={program} />
                  </Card>
                ))}
              </SimpleGrid>
            ) : <Text role="status">{t('empty')}</Text>}
            {data.pagination.totalItems > 0 && (
              <ListPagination label={t('title')} summary={summarizeListPage(data.pagination, data.items.length)}
                pageSize={filters.pageSize} pageSizes={listPageSizes}
                onPageChange={page => changePage({ ...filters, page })}
                onPageSizeChange={pageSize => changePage({ ...filters, pageSize, page: 1 })} />
            )}
          </>
        )}
      </Stack>
    </Container>
  );
}
