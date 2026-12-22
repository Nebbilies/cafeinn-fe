'use client';

import { useState } from 'react';
import { Alert, Button, Group, Pagination, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { readLiveReconciliation } from '../api/payments-live.api';
import { livePaymentKeys } from '../api/payments-live.queries';
import { paymentErrorKey } from '../api/payments.queries';
import type { LivePaymentSources, LiveReconciliationCase } from '../schemas/payment-live.schema';
import { LiveReconciliationDialog } from './live-reconciliation-dialog';

const pageSize = 20;

export function LiveReconciliationQueue({ generation, writable, order, refresh, standalone = false, mayReadOrders = true }: {
  generation: string; writable: boolean; order?: LivePaymentSources; refresh: () => void; standalone?: boolean; mayReadOrders?: boolean;
}) {
  const { t } = useTranslation('payments');
  const money = useFormatMoney();
  const [open, setOpen] = useState(standalone);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<LiveReconciliationCase>();
  const [outcome, setOutcome] = useState<{ id: number; shift?: number }>();
  const query = useQuery({
    queryKey: livePaymentKeys.reconciliation(generation, page, pageSize),
    queryFn: ({ signal }) => readLiveReconciliation(page, pageSize, signal),
    enabled: open,
  });
  const last = Math.max(1, query.data?.pagination.totalPages ?? page);
  if (page > last) setPage(last);
  return <Stack>
    {!standalone && <Button variant="subtle" onClick={() => setOpen(!open)}>{t('reconcile.open')}</Button>}
    {outcome && <Alert color="green">{t(outcome.shift === undefined ? 'live.returned' : 'live.reconciled', outcome)}</Alert>}
    {open && <>
      {query.isPending && <Text>{t('live.loading')}</Text>}
      {query.isError && <Alert color="red">{t(paymentErrorKey(query.error))}</Alert>}
      {query.data?.items.length === 0 && <Text>{t('live.noCases')}</Text>}
      {query.data?.items.map((item) => <Group key={item.transactionId} justify="space-between">
        <Text>{t('live.caseTitle', { id: item.transactionId })} · {money(item.amount)} · {item.bankReference ?? '—'}</Text>
        {writable && <Button variant="light" onClick={() => setSelected(item)}>{t('live.caseDetails')}</Button>}
      </Group>)}
      {last > 1 && <Pagination value={page} total={last} onChange={setPage} />}
    </>}
    {selected && writable && <LiveReconciliationDialog key={selected.transactionId} item={selected} order={order}
      generation={generation} mayReadOrders={mayReadOrders} onClose={() => setSelected(undefined)} onResult={(value) => {
        refresh();
        if (value) { setOutcome(value); setSelected(undefined); }
      }} />}
  </Stack>;
}
