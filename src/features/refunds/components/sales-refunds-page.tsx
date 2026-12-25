'use client';

import { liveRefundsEnabled } from '@/shared/config/env';
import { useState } from 'react';
import { Button, Group, Loader, Pagination, Paper, Stack, Tabs, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { refundErrorKey } from '../api/refunds.queries';
import { useUnresolvedCollections } from '../hooks/use-unresolved-collections';
import { RefundExecutionDialog } from './refund-execution-dialog';
import { RefundList, refundPageSize } from './refund-list';
import { UnresolvedCollectionsTable } from './unresolved-collections-table';
import { useRefundFilters } from './use-refund-filters';

type Tab = 'requests' | 'unresolved';

/** `/portal/sales/refunds` (D32, `sales.manage`): requests that need action first, and *Cần đối soát*. */
export function SalesRefundsPage() {
  const { t } = useTranslation('refunds');
  const { filters, params, navigate } = useRefundFilters('ALL', liveRefundsEnabled ? { source: 'fixture' } : {});
  const tab: Tab = params.get('tab') === 'unresolved' ? 'unresolved' : 'requests';
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const show = (text: string) => setToast((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
  return (
    <>
      <PortalPageHeader title={t('list.salesTitle')} context={t('list.salesContext')} />
      <Tabs value={tab} onChange={(value) => navigate({ ...filters, page: 1, request: null }, { tab: value === 'unresolved' ? 'unresolved' : null, source: liveRefundsEnabled ? 'fixture' : null })} keepMounted={false}>
        <Tabs.List mb="md">
          <Tabs.Tab value="requests">{t('list.tabs.requests')}</Tabs.Tab>
          <Tabs.Tab value="unresolved">{t('list.tabs.unresolved')}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="requests">
          <RefundList scope="sales" filters={filters} onChange={(next) => navigate(next)} />
        </Tabs.Panel>
        <Tabs.Panel value="unresolved">
          <UnresolvedPanel />
        </Tabs.Panel>
      </Tabs>
      <RefundExecutionDialog requestId={filters.request} onClose={() => {
        navigate({ ...filters, request: null }, { tab: tab === 'unresolved' ? 'unresolved' : null, source: liveRefundsEnabled ? 'fixture' : null });
        setToast(null);
      }} onDone={show} />
      <FeedbackToast message={filters.request === null ? toast : null} onClose={() => setToast(null)} />
    </>
  );
}

function UnresolvedPanel() {
  const { t } = useTranslation('refunds');
  const [page, setPage] = useState(1);
  const query = useUnresolvedCollections({ page, pageSize: refundPageSize });
  const totalPages = query.data?.pagination.totalPages;
  if (totalPages !== undefined && page > Math.max(1, totalPages)) setPage(Math.max(1, totalPages));
  const body = () => {
    if (query.isError && !query.data) {
      return (
        <Stack gap="xs" align="flex-start" role="alert">
          <Text size="sm">{t('unresolved.loadError')} {t(refundErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('retry')}</Button>
        </Stack>
      );
    }
    if (!query.data) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
    if (query.data.items.length === 0) return <Text size="sm" c="dimmed" py="md">{t('unresolved.empty')}</Text>;
    return <UnresolvedCollectionsTable items={query.data.items} />;
  };
  return (
    <Paper withBorder p="md">
      <Stack gap="md">
        {body()}
        {totalPages !== undefined && totalPages > 1 && <Group justify="flex-end"><Pagination size="sm" total={totalPages} value={page} onChange={setPage} /></Group>}
      </Stack>
    </Paper>
  );
}
