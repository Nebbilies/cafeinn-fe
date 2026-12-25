'use client';

import { useRef, useState } from 'react';
import { Alert, Badge, Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { ApiError } from '@/shared/api/api-error';
import { parsePositiveId } from '@/shared/utils/url-id';
import { applyLiveReceipt, readLivePaymentSources, recordLiveReturn } from '../api/payments-live.api';
import { paymentErrorKey, sameSession } from '../api/payments.queries';
import { dueAllocations, matchingReceiptAllocations, singleOrderAllocation } from '../payment-live-allocation';
import type { LivePaymentSources, LiveReconciliationCase } from '../schemas/payment-live.schema';
import classes from './payments.module.css';

export function LiveReconciliationDialog({ item, order, generation, mayReadOrders, unclear, onUnclear, onCheck, onClose, onResult }: {
  item: LiveReconciliationCase;
  order?: LivePaymentSources;
  mayReadOrders: boolean;
  unclear: boolean;
  onUnclear: () => void;
  onCheck: () => Promise<boolean>;
  generation: string;
  onClose: () => void;
  onResult: (label?: { id: number; shift?: number; orderId?: number; rentalIds?: number[] }) => void;
}) {
  const { t } = useTranslation('payments');
  const money = useFormatMoney();
  const client = useQueryClient();
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [reviewedOrder, setReviewedOrder] = useState(order);
  const [target, setTarget] = useState('');
  const sending = useRef(false);
  const writeStarted = useRef(false);
  const allocations = reviewedOrder?.status === 'OPEN' ? singleOrderAllocation(dueAllocations(reviewedOrder.sources), item.amount) : null;
  const canReturn = item.method === 'BANK_TRANSFER' && item.bankReference !== null;
  const lookup = useMutation({
    retry: false,
    mutationFn: (id: number) => readLivePaymentSources(id),
    onSuccess: (fresh, id) => {
      if (!sameSession(client, generation)) return;
      if (fresh.orderId === id) setReviewedOrder(fresh);
      else setError('invalidLink');
    },
    onError: (cause) => {
      if (sameSession(client, generation)) setError(paymentErrorKey(cause));
    },
  });
  const mutate = useMutation({
    retry: false,
    mutationFn: async (action: 'apply' | 'return') => {
      if (!sameSession(client, generation)) return undefined;
      if (action === 'return') {
        writeStarted.current = true;
        return { result: await recordLiveReturn(item.transactionId, reference.trim()) };
      }
      if (!allocations || !reviewedOrder) return undefined;
      const fresh = await readLivePaymentSources(reviewedOrder.orderId);
      if (!sameSession(client, generation)) return undefined;
      if (fresh.orderId !== reviewedOrder.orderId) {
        setError('invalidLink');
        return undefined;
      }
      const next = fresh.status === 'OPEN' ? singleOrderAllocation(dueAllocations(fresh.sources), item.amount) : null;
      if (!next || fresh.dueAmount !== reviewedOrder.dueAmount || JSON.stringify(next) !== JSON.stringify(allocations)) {
        setReviewedOrder(fresh);
        setError('live.reviewBalance');
        onResult();
        return undefined;
      }
      writeStarted.current = true;
      const result = await applyLiveReceipt(item.transactionId, note.trim(), next);
      const verified = result.transactionId === item.transactionId && matchingReceiptAllocations(next, result.allocations);
      return { result, orderId: verified ? fresh.orderId : undefined,
        rentalIds: verified ? next.flatMap((line) => line.roomRentalId ? [line.roomRentalId] : []) : [] };
    },
  });

  async function submit(action: 'apply' | 'return') {
    if (sending.current || unclear) return;
    sending.current = true;
    writeStarted.current = false;
    setError(undefined);
    try {
      const response = await mutate.mutateAsync(action);
      const result = response?.result;
      if (result && sameSession(client, generation)) onResult({
        id: result.transactionId,
        shift: result.status === 'SUCCEEDED' ? result.receivedInShiftId : undefined,
        orderId: response && 'orderId' in response ? response.orderId : undefined,
        rentalIds: response && 'rentalIds' in response ? response.rentalIds : undefined,
      });
    } catch (cause) {
      if (sameSession(client, generation)) {
        const unknownOutcome = writeStarted.current && (!(cause instanceof ApiError) || cause.status >= 500);
        if (unknownOutcome) onUnclear();
        else setError(paymentErrorKey(cause));
        onResult();
      }
    } finally {
      sending.current = false;
    }
  }

  async function checkStatus() {
    setChecking(true);
    setError(undefined);
    try {
      if (!await onCheck()) setError('live.reconciliationCaseMissing');
    } catch (cause) {
      setError(paymentErrorKey(cause));
    } finally {
      setChecking(false);
    }
  }

  const working = mutate.isPending || checking;
  return <Modal opened onClose={onClose} title={t('live.caseTitle', { id: item.transactionId })}
    closeOnClickOutside={!working} closeOnEscape={!working} withCloseButton={!working}>
    <Stack gap="md">
      <Group justify="space-between" align="flex-start">
        <strong className={classes.paymentAmount}>{money(item.amount)}</strong>
        <Badge color="warning" className={classes.statusBadge}>{t('reconcile.badge')}</Badge>
      </Group>
      {item.bankReference && <dl className={classes.facts}>
        <div className={classes.fact}><dt>{t('live.bankReference')}</dt><dd>{item.bankReference}</dd></div>
      </dl>}
      {unclear && <Alert color="warning" role="status">
        <Stack gap="xs" align="flex-start">
          <Text>{t('live.verifyResolution')}</Text>
          <Button size="xs" variant="default" loading={checking} onClick={() => void checkStatus()}>
            {t('live.refresh')}
          </Button>
        </Stack>
      </Alert>}
      {error && <Alert color="warning">{t(error)}</Alert>}
      <section className={classes.methodSection} aria-label={t('live.apply')}>
        <h3>{reviewedOrder ? t('live.applyTo', { order: reviewedOrder.orderCode }) : t('live.apply')}</h3>
        {!order && mayReadOrders && <>
          <TextInput label={t('live.targetOrder')} inputMode="numeric" value={target}
            disabled={mutate.isPending || lookup.isPending || unclear}
            onChange={(event) => { setTarget(event.currentTarget.value); setReviewedOrder(undefined); }} />
          <Button variant="light" loading={lookup.isPending} disabled={mutate.isPending || unclear || !parsePositiveId(target)}
            onClick={() => {
              const id = parsePositiveId(target);
              if (id === null) return;
              setError(undefined);
              setReviewedOrder(undefined);
              lookup.mutate(id);
            }}>{t('live.loadTargetOrder')}</Button>
        </>}
        {!mayReadOrders && !order && <Text size="sm">{t('live.targetPermission')}</Text>}
        {allocations && reviewedOrder ? <>
          <dl className={classes.totals}>
            {allocations.map((allocation) => (
              <div className={classes.totalRow} key={`o${allocation.orderId}:e${allocation.eventSurchargeId}:r${allocation.roomRentalId}`}>
                <dt>
                  {t(allocation.orderId ? 'live.items' : allocation.eventSurchargeId ? 'live.surcharge' : 'live.room')}
                  <span className={classes.meta}>#{allocation.orderId ?? allocation.eventSurchargeId ?? allocation.roomRentalId}</span>
                </dt>
                <dd>{money(allocation.amount)}</dd>
              </div>
            ))}
          </dl>
          <TextInput label={t('live.note')} maxLength={255} value={note} onChange={(event) => setNote(event.currentTarget.value)} />
          <Button loading={mutate.isPending} disabled={unclear || !note.trim()} onClick={() => void submit('apply')}>{t('live.apply')}</Button>
        </> : reviewedOrder ? <Alert color="warning">{t('live.handoff')}</Alert> : null}
      </section>
      {canReturn && <section className={classes.methodSection} aria-label={t('live.bankReturn')}>
        <h3>{t('live.bankReturn')}</h3>
        <TextInput label={t('live.returnReference')} maxLength={50} value={reference} onChange={(event) => setReference(event.currentTarget.value)} />
        <Button variant="outline" loading={mutate.isPending} disabled={unclear || !reference.trim()} onClick={() => void submit('return')}>
          {t('live.recordReturn')}
        </Button>
      </section>}
    </Stack>
  </Modal>;
}
