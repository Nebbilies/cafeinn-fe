'use client';

import { Alert, Badge, Button, Card, Container, Group, Pagination, Select, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { publicEnvironment } from '@/shared/config/env';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeImage } from '@/shared/ui/cafe-image';
import { fetchPublicMenu, fetchPublicMenuCategories, publicMenuKey } from '../api/public-menu.api';
import classes from './public-menu.module.css';

export function PublicMenuPage() {
  const { t, i18n } = useTranslation();
  const money = useFormatMoney();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [keyword] = useDebouncedValue(search.trim(), 200);
  const filter = { search: keyword, category: category ?? undefined, page };
  const result = useQuery({
    queryKey: [...publicMenuKey, 'items', filter],
    queryFn: ({ signal }) => fetchPublicMenu(publicEnvironment.apiBaseUrl, filter, signal),
    refetchInterval: 30_000,
    retry: false,
  });
  const categories = useQuery({
    queryKey: [...publicMenuKey, 'categories'],
    queryFn: ({ signal }) => fetchPublicMenuCategories(publicEnvironment.apiBaseUrl, signal),
    refetchInterval: 30_000,
    retry: false,
  });
  const totalPages = Math.max(1, result.data?.pagination.totalPages ?? page);
  if (page > totalPages) setPage(totalPages);
  const updated = result.data?.catalogUpdatedAt;
  const locale = i18n.language === 'en' ? 'en-US' : 'vi-VN';
  const date = updated ? new Date(updated) : undefined;
  const updateLabel = date && t('publicMenu.updated', {
    date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' }).format(date),
    time: new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(date),
  });

  function clear() {
    setSearch('');
    setCategory(null);
    setPage(1);
  }

  return (
    <Container size="lg" className={classes.container}>
      <Stack gap="lg">
        <Title order={1}>{t('publicMenu.title')}</Title>
        <div className={classes.filters}>
          <TextInput type="search" label={t('publicMenu.search')} placeholder={t('publicMenu.searchHint')}
            value={search} onChange={(event) => { setSearch(event.currentTarget.value); setPage(1); }} maxLength={100} />
          <Select label={t('menu.category')} placeholder={t('publicMenu.allCategories')} value={category} clearable
            data={(categories.data ?? []).map((entry) => ({ value: String(entry.id), label: entry.name }))}
            onChange={(value) => { setCategory(value); setPage(1); }} />
          {(search || category) && <Button variant="default" onClick={clear}>{t('publicMenu.clear')}</Button>}
        </div>
        {updateLabel && <Text size="sm" c="dimmed">{updateLabel}</Text>}
        {(result.isError || categories.isError) && (
          <Alert color="red" role="alert">
            <Group justify="space-between"><Text size="sm">{t('publicMenu.error')}</Text>
              <Button size="xs" variant="light" onClick={() => { void result.refetch(); void categories.refetch(); }}>
                {t('images.retry')}
              </Button>
            </Group>
          </Alert>
        )}
        {result.isPending && <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} role="status" aria-label={t('auth.loading')}>
          {[1, 2, 3].map((index) => <Skeleton key={index} height={216} />)}
        </SimpleGrid>}
        {result.data && page <= totalPages && (result.data.items.length === 0 ? (
          <Stack align="center" py="xl" role="status">
            <Text>{t(search || category ? 'publicMenu.noResults' : 'publicMenu.empty')}</Text>
            {(search || category) && <Button variant="subtle" onClick={clear}>{t('publicMenu.clear')}</Button>}
          </Stack>
        ) : (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} spacing="md" component="ul" className={classes.list}>
            {result.data.items.map((item) => (
              <Card component="li" withBorder radius="md" key={item.id} p="md" className={classes.card}>
                <Card.Section className={classes.image}><CafeImage src={item.imageUrl} alt="" ratio="var(--public-menu-image-ratio, 16 / 9)" /></Card.Section>
                <Stack gap="xs" className={classes.itemText}>
                  <Text size="xs" c="dimmed">{item.category.name} / {item.code}</Text>
                  <Title order={2} size="h4">{item.name}</Title>
                  <Group justify="space-between" gap="xs" align="center">
                    <Text fw={700}>{money(item.unitPrice)}</Text>
                    {item.status === 'OUT_OF_STOCK' && <Badge color="orange" variant="light">{t('menu.status.OUT_OF_STOCK')}</Badge>}
                  </Group>
                </Stack>
              </Card>
            ))}
          </SimpleGrid>
        ))}
        {totalPages > 1 && <Pagination total={totalPages} value={page} onChange={setPage} siblings={0} boundaries={1} />}
      </Stack>
    </Container>
  );
}
