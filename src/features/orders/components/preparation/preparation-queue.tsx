'use client';

import { useEffect, useState } from 'react';
import { Button, Group, Loader, Paper, SegmentedControl, Select, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { ListPagination } from '@/shared/ui/list-pagination';
import { usePreparationQueue } from '../../hooks/use-preparation-queue';
import type { PreparationCriteria } from '../../schemas/preparation.schema';
import { PreparationOrderCard } from './preparation-order-card';
import classes from '../orders.module.css';

type PreparationQueueProps = {
  criteria: PreparationCriteria;
  selectedId: number | null;
  onCriteriaChange: (criteria: PreparationCriteria) => void;
  onSelect: (orderId: number) => void;
};

const filters = ['ALL', 'DINE_IN', 'STUDY_ROOM', 'TAKEAWAY'] as const;

/** BH04 queue (344px): tabs, search, location filter and the order cards. */
export function PreparationQueue({ criteria, selectedId, onCriteriaChange, onSelect }: PreparationQueueProps) {
  const { t } = useTranslation();
  const queue = usePreparationQueue(criteria);
  const data = queue.data;
  const pagination = data?.pagination;
  const lastPage = Math.max(1, pagination?.totalPages ?? 1);
  useEffect(() => {
    if (!queue.isPlaceholderData && pagination && pagination.page > lastPage) {
      onCriteriaChange({ ...criteria, page: lastPage });
    }
  }, [criteria, lastPage, onCriteriaChange, pagination, queue.isPlaceholderData]);
  // While new criteria load, `data` still holds the previous result (keepPreviousData). Labels follow
  // the criteria that result belongs to, and the cards are dimmed until the new result arrives.
  const retained = queue.isPlaceholderData;
  const [shown, setShown] = useState(criteria);
  if (!retained && data && shown !== criteria) setShown(criteria);
  const filtered = shown.search.trim() !== '' || shown.serviceType !== null;

  const list = () => {
    if (queue.isError && !data) {
      return (
        <Stack gap="xs" align="flex-start" role="alert" className={classes.queueState}>
          <Text size="sm" fw={500}>{t('orders.preparation.loadError')}</Text>
          <Text size="sm" c="dimmed">{t('orders.preparation.loadErrorHint')}</Text>
          <Button variant="default" size="sm" onClick={() => queue.refetch()}>{t('orders.retry')}</Button>
        </Stack>
      );
    }
    if (!data) return <Stack align="center" className={classes.queueState}><Loader size="sm" aria-label={t('orders.preparation.loading')} /></Stack>;
    if (data.items.length === 0) {
      return (
        <Stack gap="xs" align="flex-start" className={`${classes.queueState} ${retained ? classes.queueRetained : ''}`}>
          <Text size="sm" fw={500}>{t('orders.preparation.empty')}</Text>
          <Text size="sm" c="dimmed">{t('orders.preparation.emptyHint')}</Text>
          {filtered && <Button variant="default" size="sm" onClick={() => onCriteriaChange({ ...criteria, search: '', serviceType: null, page: 1 })}>{t('orders.preparation.clearFilters')}</Button>}
        </Stack>
      );
    }
    return (
      <ul
        className={`${classes.queueList} ${retained ? classes.queueRetained : ''}`}
        aria-label={t(`orders.preparation.tabs.${shown.tab}`, { count: data.counts[shown.tab] })}
        aria-busy={retained}
      >
        {data.items.map((item) => (
          <li key={item.orderId}><PreparationOrderCard item={item} serverTime={data.serverTime} receivedAt={data.receivedAt} selected={item.orderId === selectedId} onSelect={onSelect} /></li>
        ))}
      </ul>
    );
  };

  return (
    <Paper withBorder radius="md" className={classes.queue} component="section" aria-label={t('orders.preparation.queue')}>
      <Stack gap="md">
        <SegmentedControl
          fullWidth
          value={criteria.tab}
          onChange={(tab) => onCriteriaChange({ ...criteria, tab: tab as PreparationCriteria['tab'], page: 1 })}
          data={(['pending', 'prepared'] as const).map((tab) => ({ value: tab, label: t(`orders.preparation.tabs.${tab}`, { count: data?.counts[tab] ?? 0 }) }))}
        />
        <TextInput
          leftSection={<CafeIcon name="search" />}
          leftSectionPointerEvents="none"
          value={criteria.search}
          onChange={(event) => onCriteriaChange({ ...criteria, search: event.currentTarget.value, page: 1 })}
          placeholder={t('orders.preparation.searchPlaceholder')}
          aria-label={t('orders.preparation.search')}
        />
        <Select
          aria-label={t('orders.preparation.location')}
          value={criteria.serviceType ?? 'ALL'}
          allowDeselect={false}
          onChange={(value) => onCriteriaChange({ ...criteria, page: 1, serviceType: value === 'ALL' || value === null ? null : value as PreparationCriteria['serviceType'] })}
          data={filters.map((value) => ({ value, label: t(`orders.preparation.filters.${value}`) }))}
        />
      </Stack>
      {(shown.tab === 'prepared' || retained) && (
        <Group justify="space-between" gap="xs">
          {shown.tab === 'prepared' && (
            <Text size="xs" c="dimmed">{t('orders.preparation.newestFirst')}</Text>
          )}
          {retained && (
            <Group gap={6} ml="auto" role="status">
              <Loader size={12} aria-hidden />
              <Text size="xs" c="dimmed">{t('orders.preparation.loading')}</Text>
            </Group>
          )}
        </Group>
      )}
      {list()}
      {data && pagination && !retained && (
        <ListPagination compact label={t('orders.preparation.queue')} pageSize={pagination.pageSize} pageSizes={[10, 25, 50]}
          summary={{ page: pagination.page, pageCount: lastPage, total: pagination.totalItems,
            start: data.items.length ? (pagination.page - 1) * pagination.pageSize + 1 : 0,
            end: data.items.length ? (pagination.page - 1) * pagination.pageSize + data.items.length : 0 }}
          onPageChange={(page) => onCriteriaChange({ ...criteria, page })}
          onPageSizeChange={(pageSize) => onCriteriaChange({ ...criteria, pageSize, page: 1 })} />
      )}
    </Paper>
  );
}
