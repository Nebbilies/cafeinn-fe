'use client';

import { useState } from 'react';
import { Button, Loader, Paper, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { usePosMenu } from '../../hooks/use-pos-menu';
import { orderErrorKey } from '../../api/orders.queries';
import { visibleMenuItems } from '../../pos-view';
import type { MenuItem } from '../../schemas/order.schema';
import { ProductCard } from './product-card';
import classes from '../orders.module.css';

/**
 * Cafe/POS/MenuBrowser: category rail, search across all categories, product grid (D18).
 * `locked` disables the products while a confirmation is sending the draft.
 */
export function MenuBrowser({ onAdd, locked = false }: { onAdd: (item: MenuItem) => void; locked?: boolean }) {
  const { t } = useTranslation();
  const menu = usePosMenu();
  const [chosenCategory, setChosenCategory] = useState<number | null>(null);
  const [search, setSearch] = useState('');

  if (menu.isError && !menu.data) {
    return (
      <Paper withBorder radius="md" p="md">
        <Stack gap="sm" align="flex-start" role="alert">
          <Text size="sm">{t(orderErrorKey(menu.error))}</Text>
          <Button variant="default" size="sm" onClick={() => menu.refetch()}>{t('orders.retry')}</Button>
        </Stack>
      </Paper>
    );
  }
  if (!menu.data) {
    return <Paper withBorder radius="md" p="xl"><Loader size="sm" aria-label={t('orders.pos.menu.loading')} /></Paper>;
  }

  const { categories, items } = menu.data;
  const categoryId = chosenCategory ?? categories[0]?.id ?? null;
  const shown = visibleMenuItems(items, categoryId, search);
  const category = categories.find((item) => item.id === categoryId);
  const searching = search.trim() !== '';

  return (
    <Paper withBorder radius="md" className={classes.menu}>
      <nav className={classes.rail} aria-label={t('orders.pos.menu.categories')}>
        <p className={classes.railTitle}>{t('orders.pos.menu.categories')}</p>
        {categories.map((item) => (
          <UnstyledButton
            key={item.id}
            className={classes.railButton}
            aria-pressed={!searching && item.id === categoryId}
            onClick={() => { setChosenCategory(item.id); setSearch(''); }}
          >
            {item.name}
          </UnstyledButton>
        ))}
      </nav>
      <div className={classes.products}>
        <TextInput
          value={search}
          leftSection={<CafeIcon name="search" />}
          leftSectionPointerEvents="none"
          onChange={(event) => setSearch(event.currentTarget.value)}
          placeholder={t('orders.pos.menu.searchPlaceholder')}
          aria-label={t('orders.pos.menu.search')}
        />
        <h2 className={classes.groupTitle}>
          {searching ? t('orders.pos.menu.results', { count: shown.length }) : t('orders.pos.menu.group', { name: category?.name ?? '', count: shown.length })}
        </h2>
        {shown.length === 0 ? (
          <Text size="sm" c="dimmed">{t('orders.pos.menu.empty')}</Text>
        ) : (
          <div className={classes.productGrid}>
            {shown.map((item) => <ProductCard key={item.id} item={item} onAdd={onAdd} locked={locked} />)}
          </div>
        )}
      </div>
    </Paper>
  );
}
