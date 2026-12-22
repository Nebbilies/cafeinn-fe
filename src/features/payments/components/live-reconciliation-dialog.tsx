'use client';

import { useRef, useState } from 'react';
import { Alert, Button, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { ApiError } from '@/shared/api/api-error';
import { applyLiveReceipt, readLivePaymentSources, recordLiveReturn } from '../api/payments-live.api';
import { paymentErrorKey, sameSession } from '../api/payments.queries';
import { dueAllocations, singleOrderAllocation } from '../payment-live-allocation';
import type { LivePaymentSources, LiveReconciliationCase } from '../schemas/payment-live.schema';

export function LiveReconciliationDialog({ item, order, generation, onClose, onResult }: {
  item: LiveReconciliationCase;
  order: LivePaymentSources;
  generation: string;
  onClose: () => void;
  onResult: (label?: { id: number; shift?: number }) => void;
}) {
  const { t } = useTranslation('payments');
  const money = useFormatMoney();
  const client = useQueryClient();
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string>();
  const [unclear, setUnclear] = useState(false);
  const [reviewedOrder, setReviewedOrder] = useState(order);
  const sending = useRef(false);
  const writeStarted = useRef(false);
  const allocations = reviewedOrder.status === 'OPEN' ? singleOrderAllocation(dueAllocations(reviewedOrder.sources), item.amount) : null;
  const canReturn = item.method === 'BANK_TRANSFER' && item.bankReference !== null;
  const mutate = useMutation({
    retry: false,
    mutationFn: async (action: 'apply' | 'return') => {
      if (!sameSession(client, generation)) return undefined;
      if (action === 'return') {
        writeStarted.current = true;
        return recordLiveReturn(item.transactionId, reference.trim());
      }
      if (!allocations) return undefined;
      const fresh = await readLivePaymentSources(reviewedOrder.orderId);
      if (!sameSession(client, generation)) return undefined;
      const next = fresh.status === 'OPEN' ? singleOrderAllocation(dueAllocations(fresh.sources), item.amount) : null;
      if (fresh.dueAmount !== reviewedOrder.dueAmount || JSON.stringify(next) !== JSON.stringify(allocations)) {
        setReviewedOrder(fresh);
        setError('live.reviewBalance');
        onResult();
        return undefined;
      }
      writeStarted.current = true;
      return applyLiveReceipt(item.transactionId, note.trim(), allocations);
    },
  });

  async function submit(action: 'apply' | 'return') {
    if (sending.current || unclear) return;
    sending.current = true;
    writeStarted.current = false;
    setError(undefined);
    try {
      const result = await mutate.mutateAsync(action);
      if (result && sameSession(client, generation)) onResult({
        id: result.transactionId,
        shift: result.status === 'SUCCEEDED' ? result.receivedInShiftId : undefined,
      });
    } catch (cause) {
      if (sameSession(client, generation)) {
        const unknownOutcome = writeStarted.current && (!(cause instanceof ApiError) || cause.status >= 500);
        setUnclear(unknownOutcome);
        setError(unknownOutcome ? 'live.verifyResolution' : paymentErrorKey(cause));
        onResult();
      }
    } finally {
      sending.current = false;
    }
  }

  return <Modal opened onClose={onClose} title={t('live.caseTitle', { id: item.transactionId })}
    closeOnClickOutside={!mutate.isPending} closeOnEscape={!mutate.isPending} withCloseButton={!mutate.isPending}>
    <Stack>
      <Text>{money(item.amount)} · {item.bankReference ?? '—'}</Text>
      {error && <Alert color="yellow">{t(error)}</Alert>}
      {allocations ? <>
        <Text fw={600}>{t('live.applyTo', { order: order.orderCode })}</Text>
        {allocations.map((allocation) => <Text size="sm" key={`o${allocation.orderId}:e${allocation.eventSurchargeId}:r${allocation.roomRentalId}`}>
          {t(allocation.orderId ? 'live.items' : allocation.eventSurchargeId ? 'live.surcharge' : 'live.room')}
          {' #'}{allocation.orderId ?? allocation.eventSurchargeId ?? allocation.roomRentalId} · {money(allocation.amount)}
        </Text>)}
        <TextInput label={t('live.note')} maxLength={255} value={note} onChange={(event) => setNote(event.currentTarget.value)} />
        <Button loading={mutate.isPending} disabled={unclear || !note.trim()} onClick={() => void submit('apply')}>{t('live.apply')}</Button>
      </> : <Alert color="yellow">{t('live.handoff')}</Alert>}
      {canReturn && <>
        <TextInput label={t('live.returnReference')} maxLength={50} value={reference} onChange={(event) => setReference(event.currentTarget.value)} />
        <Button variant="outline" loading={mutate.isPending} disabled={unclear || !reference.trim()} onClick={() => void submit('return')}>
          {t('live.recordReturn')}
        </Button>
      </>}
    </Stack>
  </Modal>;
}
