'use client';

import { useState } from 'react';
import { Alert, Button, Pagination, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { readLiveReconciliation } from '../api/payments-live.api';
import { livePaymentKeys } from '../api/payments-live.queries';
import { paymentErrorKey, sameSession } from '../api/payments.queries';
import type { LivePaymentSources, LiveReconciliationCase } from '../schemas/payment-live.schema';
import { LiveReconciliationDialog } from './live-reconciliation-dialog';
import classes from './payments.module.css';

const pageSize = 20;

function readUncertainCases(key: string): number[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id) => Number.isSafeInteger(id) && id > 0) : [];
  } catch {
    return [];
  }
}

export function LiveReconciliationQueue({ generation, writable, order, refresh, standalone = false, mayReadOrders = true, onConfirmed }: {
  generation: string; writable: boolean; order?: LivePaymentSources; refresh: () => void; standalone?: boolean; mayReadOrders?: boolean; onConfirmed?: (transactionId: number, rentalIds: number[]) => void;
}) {
  const { t } = useTranslation('payments');
  const money = useFormatMoney();
  const client = useQueryClient();
  const recoveryKey = `cafeinn.live-reconciliation.${generation}`;
  const [open, setOpen] = useState(standalone);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<LiveReconciliationCase>();
  const [outcome, setOutcome] = useState<{ id: number; shift?: number }>();
  const [uncertain, setUncertain] = useState(() => readUncertainCases(recoveryKey));
  const query = useQuery({
    queryKey: livePaymentKeys.reconciliation(generation, page, pageSize),
    queryFn: ({ signal }) => readLiveReconciliation(page, pageSize, signal),
    enabled: open,
  });
  const last = Math.max(1, query.data?.pagination.totalPages ?? page);
  if (page > last) setPage(last);

  function saveUncertain(ids: number[]) {
    setUncertain(ids);
    try {
      if (ids.length === 0) sessionStorage.removeItem(recoveryKey);
      else sessionStorage.setItem(recoveryKey, JSON.stringify(ids));
    } catch {
      // The queue still keeps the guard in memory when storage is unavailable.
    }
  }

  async function checkUncertain(id: number) {
    const fresh = await readLiveReconciliation(page, pageSize);
    if (!sameSession(client, generation)) return false;
    const item = fresh.items.find((row) => row.transactionId === id);
    client.setQueryData(livePaymentKeys.reconciliation(generation, page, pageSize), fresh);
    if (!item) return false;
    setSelected(item);
    saveUncertain(uncertain.filter((value) => value !== id));
    return true;
  }

  return <Stack gap="sm">
    {!standalone && <Button variant="subtle" className={classes.listToggle} leftSection={<CafeIcon name="receipt" />}
      aria-expanded={open} onClick={() => setOpen(!open)}>{t('reconcile.open')}</Button>}
    {outcome && <Alert color="success" role="status">{t(outcome.shift === undefined ? 'live.returned' : 'live.reconciled', outcome)}</Alert>}
    {open && <>
      {query.isPending && <Text role="status">{t('live.loading')}</Text>}
      {query.isError && <Alert color="error">
        <Stack gap="xs" align="flex-start">
          <Text>{t(paymentErrorKey(query.error))}</Text>
          <Button variant="default" size="xs" onClick={() => void query.refetch()}>{t('retry')}</Button>
        </Stack>
      </Alert>}
      {query.isSuccess && query.data.items.length === 0 && <Text className={classes.emptyCases}>{t('live.noCases')}</Text>}
      {query.data && query.data.items.length > 0 && <ul className={classes.caseList}>
        {query.data.items.map((item) => <li key={item.transactionId} className={classes.caseRow}>
          <dl className={classes.caseFields}>
            <div><dt>{t('live.caseTitle', { id: item.transactionId })}</dt><dd>{t(`method.${item.method}`)}</dd></div>
            <div><dt>{t('qr.amount')}</dt><dd className={classes.paymentAmount}>{money(item.amount)}</dd></div>
            <div><dt>{t('live.bankReference')}</dt><dd>{item.bankReference ?? '—'}</dd></div>
          </dl>
          {writable && <Button variant="light" size="sm" onClick={() => setSelected(item)}>{t('live.caseDetails')}</Button>}
        </li>)}
      </ul>}
      {last > 1 && <Pagination value={page} total={last} onChange={setPage} />}
    </>}
    {selected && writable && <LiveReconciliationDialog key={selected.transactionId} item={selected} order={order}
      generation={generation} mayReadOrders={mayReadOrders} unclear={uncertain.includes(selected.transactionId)}
      onUnclear={() => saveUncertain([...new Set([...uncertain, selected.transactionId])])}
      onCheck={() => checkUncertain(selected.transactionId)}
      onClose={() => setSelected(undefined)} onResult={(value) => {
        refresh();
        if (value) {
          setOutcome(value);
          setSelected(undefined);
          if (order && value.orderId === order.orderId) onConfirmed?.(value.id, value.rentalIds ?? []);
        }
      }} />}
  </Stack>;
}
