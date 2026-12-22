'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Group, Paper, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '../../auth/api/auth.api';
import { orderKeys, preparationKeys } from '../../orders';
import { roomRentalKeys } from '../../room-bookings';
import { readLiveCurrentShift } from '../../shifts/api/current-shift-live.api';
import { PortalPageHeader } from '../../portal';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { collectLiveCash, readLivePaymentSources } from '../api/payments-live.api';
import { livePaymentKeys } from '../api/payments-live.queries';
import { paymentErrorKey, sameSession } from '../api/payments.queries';
import { useLivePayment } from '../hooks/use-live-payment';
import { recoverCash, type CashAttempt } from '../payment-recovery';
import { parseCashInput, type PaymentEntry } from '../payment-view';
import { liveCashInputSchema, type LiveCashResult, type LivePaymentSources } from '../schemas/payment-live.schema';

function allocations(sources: LivePaymentSources['sources']) {
  return [
    { orderId: sources.items.orderId, amount: sources.items.dueAmount },
    ...sources.eventSurcharges.map((item) => ({ eventSurchargeId: item.eventSurchargeId, amount: item.dueAmount })),
    ...sources.roomRentals.map((item) => ({ roomRentalId: item.roomRentalId, amount: item.dueAmount })),
  ].filter(({ amount }) => amount > 0);
}

function storedAttempt(key: string, orderId: number): CashAttempt | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    const parsed = liveCashInputSchema.safeParse(value.body);
    if (value.orderId === orderId && Number.isSafeInteger(value.shiftId) && value.shiftId > 0 && parsed.success) {
      return { orderId, shiftId: value.shiftId, body: parsed.data };
    }
  } catch {
    // Storage may be unavailable. The currently mounted screen still keeps its attempt.
  }
  return null;
}

export function LivePaymentPage({ entry }: { entry: PaymentEntry }) {
  const session = useQuery(sessionQuery).data;
  if (!session?.permissions.includes('sales.manage')) return null;
  return <LiveCashScreen key={session.sessionGeneration} entry={entry} generation={session.sessionGeneration}
    storageScope={session.sessionId ?? session.loginMarker ?? session.sessionGeneration} />;
}

function LiveCashScreen({ entry, generation, storageScope }: { entry: PaymentEntry; generation: string; storageScope: string }) {
  const { t } = useTranslation('payments');
  const money = useFormatMoney();
  const client = useQueryClient();
  const orderId = entry.orderId;
  const key = `cafeinn.live-cash.${storageScope}.${orderId}`;
  const query = useLivePayment(orderId, null);
  const write = useMutation({ mutationFn: ({ body }: CashAttempt) => collectLiveCash(orderId, body), retry: false });
  const [attempt, setAttempt] = useState(() => storedAttempt(key, orderId));
  const [input, setInput] = useState('');
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<LiveCashResult>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const data = query.data;
  const tender = parseCashInput(input);

  function retain(value: CashAttempt | null) {
    setAttempt(value);
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch {
      // The in-memory attempt still blocks another collection.
    }
  }

  function refresh() {
    void client.invalidateQueries({ queryKey: livePaymentKeys.session(generation) });
    void client.invalidateQueries({ queryKey: orderKeys.all });
    void client.invalidateQueries({ queryKey: preparationKeys.all });
    void client.invalidateQueries({ queryKey: roomRentalKeys.all });
  }

  function show(value: LiveCashResult, shiftId: number) {
    if (!sameSession(client, generation)) return;
    retain(null);
    setResult(value);
    if (value.transaction.receivedInShiftId !== shiftId) setError('live.shiftMismatch');
    refresh();
  }

  async function submit(retry: boolean) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      if (retry && attempt) {
        const recovered = await recoverCash(attempt, {
          reread: () => readLivePaymentSources(orderId),
          readShiftId: async () => (await readLiveCurrentShift())?.id ?? null,
          send: () => {
            if (!sameSession(client, generation)) throw new Error('Session changed');
            return write.mutateAsync(attempt);
          },
        });
        if (recovered) show(recovered.result, attempt.shiftId);
        else if (sameSession(client, generation)) setError('live.verifyReceipt');
        return;
      }
      if (!data || tender === null || tender < data.dueAmount || attempt) return;
      const current = await readLivePaymentSources(orderId);
      if (current.status !== 'OPEN' || current.qrIntent || current.reconciliationTransactions.length > 0 ||
        current.dueAmount !== data.dueAmount || JSON.stringify(allocations(current.sources)) !== JSON.stringify(allocations(data.sources))) {
        setError('live.reviewBalance');
        refresh();
        return;
      }
      const shift = await readLiveCurrentShift();
      if (!sameSession(client, generation)) return;
      if (!shift) { setError('apiErrors.SHIFT_NOT_OPEN'); return; }
      const body = liveCashInputSchema.parse({
        requestKey: crypto.randomUUID(), amount: current.dueAmount, cashTendered: tender, allocations: allocations(current.sources),
      });
      const next = { orderId, shiftId: shift.id, body };
      retain(next);
      try {
        show(await write.mutateAsync(next), shift.id);
      } catch (cause) {
        if (sameSession(client, generation) && cause instanceof ApiError && cause.status < 500) retain(null);
        throw cause;
      }
    } catch (cause) {
      if (sameSession(client, generation)) {
        setError(paymentErrorKey(cause));
        refresh();
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const canCollect = data?.status === 'OPEN' && data.dueAmount > 0 && !data.qrIntent &&
    data.reconciliationTransactions.length === 0 && !attempt && !result && !entry.receipt && !query.isError;
  return (
    <>
      <PortalPageHeader title={data?.orderCode ?? t('pageTitle')} />
      <Paper p="md" withBorder>
        <Stack>
          {query.isPending && <Text>{t('live.loading')}</Text>}
          {query.isError && <Alert color="red">{t(paymentErrorKey(query.error))}</Alert>}
          {data && <Text fw={600}>{t('live.due', { amount: money(data.dueAmount) })}</Text>}
          {data?.reconciliationTransactions.length ? <Alert color="yellow">{t('live.reconciliation')}</Alert> : null}
          {error && <Alert color="yellow">{t(error)}</Alert>}
          {attempt && <Alert color="yellow">
            <Stack>
              <Text>{t('live.verifyReceipt')}</Text>
              <Button variant="outline" loading={busy} onClick={() => void submit(true)}>{t('live.recover')}</Button>
            </Stack>
          </Alert>}
          {result && <Alert color="green">{t('live.cashResult', {
            id: result.transactionId, shift: result.transaction.receivedInShiftId, change: money(result.change),
          })}</Alert>}
          {canCollect && <Group align="end">
            <TextInput label={t('cash.received')} inputMode="numeric" value={input} disabled={busy}
              onChange={(event) => setInput(event.currentTarget.value)} />
            <Button loading={busy} disabled={tender === null || tender < data.dueAmount} onClick={() => void submit(false)}>
              {t('cash.confirm')}
            </Button>
          </Group>}
          <Group>
            <Button component={Link} href="/portal/sales" variant="default">{t('backToPos')}</Button>
          </Group>
        </Stack>
      </Paper>
    </>
  );
}
