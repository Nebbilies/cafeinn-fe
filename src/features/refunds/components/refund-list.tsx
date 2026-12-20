'use client';

import { useState } from 'react';
import { Button, Group, Loader, Pagination, Paper, Select, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { refundErrorKey } from '../api/refunds.queries';
import { useRefundRequests } from '../hooks/use-refund-requests';
import type { RefundFilters } from '../refund-view';
import { refundFilterSchema, type RefundScope } from '../schemas/refund.schema';
import { RefundRequestTable } from './refund-request-table';

export const refundPageSize = 20;

/** The filtered, paged request list of AD05 (`approve`) and the sales page (`sales`). */
export function RefundList({ scope, filters, onChange }: { scope: RefundScope; filters: RefundFilters; onChange: (next: RefundFilters) => void }) {
  const { t } = useTranslation('refunds');
  const [search, setSearch] = useState(filters.search);
  const query = useRefundRequests({ scope, status: filters.status, search: filters.search, page: filters.page, pageSize: refundPageSize });
  const totalPages = query.data?.pagination.totalPages;
  // Totals may shrink while the list is open: move back to the last page that exists.
  if (totalPages !== undefined && filters.page > Math.max(1, totalPages)) onChange({ ...filters, page: Math.max(1, totalPages) });

  const body = () => {
    if (query.isError && !query.data) {
      return (
        <Stack gap="xs" align="flex-start" role="alert">
          <Text size="sm">{t('list.loadError')} {t(refundErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('retry')}</Button>
        </Stack>
      );
    }
    if (!query.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
    if (query.data.items.length === 0) return <Text size="sm" c="dimmed" py="md">{t('list.empty')}</Text>;
    return <RefundRequestTable items={query.data.items} onOpen={(id) => onChange({ ...filters, request: id })} />;
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="md">
        <Group gap="sm" align="end">
          <Select label={t('list.status')} size="sm" allowDeselect={false} value={filters.status}
            data={refundFilterSchema.options.map((value) => ({ value, label: t(`list.filters.${value}`) }))}
            onChange={(value) => { const status = refundFilterSchema.safeParse(value); if (status.success) onChange({ ...filters, status: status.data, page: 1 }); }} />
          <form onSubmit={(event) => { event.preventDefault(); onChange({ ...filters, search: search.trim(), page: 1 }); }}>
            <TextInput label={t('list.search')} leftSection={<CafeIcon name="search" />} size="sm" maxLength={20} value={search} onChange={(event) => setSearch(event.currentTarget.value)}
              onBlur={() => { if (search.trim() !== filters.search) onChange({ ...filters, search: search.trim(), page: 1 }); }} />
          </form>
        </Group>
        {body()}
        {totalPages !== undefined && totalPages > 1 && (
          <Group justify="flex-end"><Pagination size="sm" total={totalPages} value={filters.page} onChange={(page) => onChange({ ...filters, page })} /></Group>
        )}
      </Stack>
    </Paper>
  );
}
