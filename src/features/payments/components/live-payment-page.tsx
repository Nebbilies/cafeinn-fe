'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Group, Paper, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '../../auth/api/auth.api';
import { orderKeys, preparationKeys } from '../../orders';
import { roomBookingKeys, roomRentalKeys } from '../../room-bookings';
import { useRoomRental } from '../../room-bookings/hooks/use-room-rental';
import { tableBoardPath } from '../../orders/table-sales-navigation';
import { readLiveCurrentShift } from '../../shifts/api/current-shift-live.api';
import { PortalPageHeader } from '../../portal';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { collectLiveCash, createLiveQr, readLivePaymentSources } from '../api/payments-live.api';
import { livePaymentKeys } from '../api/payments-live.queries';
import { paymentErrorKey, sameSession } from '../api/payments.queries';
import { useLivePayment } from '../hooks/use-live-payment';
import { useCustomerDisplayPublisher } from '../hooks/use-customer-display-publisher';
import { customerDisplayPath, customerDisplayWindow, idleSnapshot, liveQrDeadline } from '../customer-display';
import { clearLivePaymentRecovery, recoverCash, type CashAttempt } from '../payment-recovery';
import { dueAllocations } from '../payment-live-allocation';
import { canDisplayLiveQr, changePreview, parseCashInput, vietnamDateTime, type PaymentEntry } from '../payment-view';
import { liveCashInputSchema, type LiveCashResult } from '../schemas/payment-live.schema';
import { LiveQr, useQrVisibleUntil } from './live-qr';
import { LiveReconciliationQueue } from './live-reconciliation-queue';
import classes from './payments.module.css';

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

function readSaved(key: string) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function save(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Server readback can still recover a pending intent.
  }
}

export function LivePaymentPage({ entry }: { entry: PaymentEntry }) {
  const { t } = useTranslation('payments');
  const session = useQuery(sessionQuery).data;
  const rental = useRoomRental(entry.from === 'rental' ? entry.rentalId ?? null : null);
  if (!session?.permissions.includes('sales.manage')) return null;
  if (entry.from === 'rental' && rental.isPending) return <Text>{t('live.loading')}</Text>;
  if (entry.from === 'rental' && (rental.isError || rental.data?.order?.id !== entry.orderId ||
    rental.data?.status !== 'CHECKED_OUT')) {
    return <Stack>
      <Alert color="yellow">{t('invalidLink')}</Alert>
      <Button component={Link} href={tableBoardPath(entry.boardFilters)}>{t('backToPos')}</Button>
    </Stack>;
  }
  return <LiveCashScreen key={session.sessionGeneration} entry={entry} generation={session.sessionGeneration}
    storageScope={session.sessionId ?? session.loginMarker ?? session.sessionGeneration} />;
}

function LiveCashScreen({ entry, generation, storageScope }: { entry: PaymentEntry; generation: string; storageScope: string }) {
  const { t } = useTranslation('payments');
  const money = useFormatMoney();
  const client = useQueryClient();
  const orderId = entry.orderId;
  const key = `cafeinn.live-cash.${storageScope}.${orderId}`;
  const watchKey = `cafeinn.live-qr.${storageScope}.${orderId}`;
  const operationKey = watchKey + '.request';
  useEffect(() => {
    try { clearLivePaymentRecovery(sessionStorage, storageScope); } catch { /* Storage can be unavailable. */ }
  }, [storageScope]);
  const [watch, setWatch] = useState<number | null>(() => entry.transactionId ?? (Number(readSaved(watchKey)) || null));
  const [qrRequest, setQrRequest] = useState<string | null>(() => readSaved(operationKey));
  const query = useLivePayment(orderId, watch);
  const write = useMutation({ mutationFn: ({ body }: CashAttempt) => collectLiveCash(orderId, body), retry: false });
  const [attempt, setAttempt] = useState(() => storedAttempt(key, orderId));
  const [input, setInput] = useState('');
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<LiveCashResult>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const data = query.data;
  const tender = parseCashInput(input);
  const preview = data ? changePreview(data.dueAmount, tender) : null;
  const intent = data?.qrIntent;
  const adopt = watch === null && intent?.status === 'PENDING' ? intent.transactionId : null;
  if (adopt !== null) setWatch(adopt);
  useEffect(() => {
    if (watch !== null) save(watchKey, String(watch));
  }, [watch, watchKey]);
  const pending = intent?.status === 'PENDING';
  const unresolved = watch !== null && !intent;
  const needsReconciliation = Boolean(data?.reconciliationTransactions.length || intent?.status === 'RECONCILIATION_REQUIRED');
  const liveQr = intent && !query.isError && canDisplayLiveQr(data, intent.status) ? {
    qrPayload: intent.qrPayload, transferContent: intent.transferContent, amount: intent.amount,
    expiresAt: intent.expiresAt, freshUntil: query.dataUpdatedAt + 12_000,
  } : null;
  const qrVisible = useQrVisibleUntil(liveQr ? liveQrDeadline(liveQr) : undefined);
  const displaySource = useCustomerDisplayPublisher(data && data.status !== 'CANCELLED' ? {
    ...idleSnapshot, order: { code: data.orderCode, location: '' }, total: data.totalAmount,
    state: needsReconciliation ? 'NEEDS_RECONCILIATION' : data.status === 'PAID' ? 'PAID' : pending ? 'AWAITING_BANK' : 'UNPAID',
    method: pending ? 'BANK_TRANSFER' : 'CASH', qr: qrVisible && !needsReconciliation ? liveQr : null,
  } : idleSnapshot);

  const terminal = intent && !pending ? `${intent.transactionId}:${intent.status}` : null;
  useEffect(() => {
    if (!terminal) return;
    void client.invalidateQueries({ queryKey: livePaymentKeys.session(generation) });
    void client.invalidateQueries({ queryKey: orderKeys.all });
    void client.invalidateQueries({ queryKey: preparationKeys.all });
    void client.invalidateQueries({ queryKey: roomRentalKeys.all });
    void client.invalidateQueries({ queryKey: roomBookingKeys.schedule });
    void client.invalidateQueries({ queryKey: roomBookingKeys.bookings });
    void client.invalidateQueries({ queryKey: roomBookingKeys.availability });
  }, [client, generation, terminal]);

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
    void client.invalidateQueries({ queryKey: roomBookingKeys.schedule });
    void client.invalidateQueries({ queryKey: roomBookingKeys.bookings });
    void client.invalidateQueries({ queryKey: roomBookingKeys.availability });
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
        current.dueAmount !== data.dueAmount || JSON.stringify(dueAllocations(current.sources)) !== JSON.stringify(dueAllocations(data.sources))) {
        setError('live.reviewBalance');
        refresh();
        return;
      }
      const shift = await readLiveCurrentShift();
      if (!sameSession(client, generation)) return;
      if (!shift) { setError('apiErrors.SHIFT_NOT_OPEN'); return; }
      const body = liveCashInputSchema.parse({
        requestKey: crypto.randomUUID(), amount: current.dueAmount, cashTendered: tender, allocations: dueAllocations(current.sources),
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

  async function requestQr(recover: boolean) {
    if (sending.current || attempt || pending || needsReconciliation || recover !== Boolean(qrRequest)) return;
    const requestKey = recover ? qrRequest : crypto.randomUUID();
    if (!requestKey) return;
    sending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const current = await readLivePaymentSources(orderId);
      if (!sameSession(client, generation)) return;
      const existing = current.qrIntent;
      if (existing) {
        setWatch(existing.transactionId);
        refresh();
        return;
      }
      if (!recover && (current.status !== 'OPEN' || current.dueAmount <= 0 || current.reconciliationTransactions.length > 0)) {
        setError('live.reviewBalance');
        refresh();
        return;
      }
      setQrRequest(requestKey);
      save(operationKey, requestKey);
      const next = await createLiveQr(orderId, requestKey);
      if (!sameSession(client, generation)) return;
      save(operationKey, null);
      setQrRequest(null);
      save(watchKey, String(next.transactionId));
      setWatch(next.transactionId);
      refresh();
    } catch (cause) {
      if (sameSession(client, generation)) {
        if (!recover && cause instanceof ApiError && cause.status < 500) {
          save(operationKey, null);
          setQrRequest(null);
        }
        setError(paymentErrorKey(cause));
        refresh();
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const canCollect = data?.status === 'OPEN' && data.dueAmount > 0 && !pending && !unresolved &&
    !needsReconciliation && !attempt && !result && !entry.receipt && !query.isError;
  const permissions = client.getQueryData(sessionQuery.queryKey)?.permissions ?? [];
  const canReconcile = permissions.includes('refunds.approve');
  const back = entry.from === 'rental' && entry.rentalId
    ? `/portal/study-room-bookings?rental=${entry.rentalId}`
    : tableBoardPath(entry.boardFilters);
  return (
    <>
      <PortalPageHeader title={data?.orderCode ?? t('pageTitle')} />
      <Paper p="md" withBorder>
        <Stack>
          {query.isPending && <Text>{t('live.loading')}</Text>}
          {query.isError && <Alert color="red">{t(paymentErrorKey(query.error))}</Alert>}
          {data && <Text fw={600}>{t('live.due', { amount: money(data.dueAmount) })}</Text>}
          {data && dueAllocations(data.sources).map((source) => (
            <Group key={`o${source.orderId}:e${source.eventSurchargeId}:r${source.roomRentalId}`} justify="space-between">
              <Text>{t(source.orderId ? 'live.items' : source.eventSurchargeId ? 'live.surcharge' : 'live.room')}</Text>
              <Text>{money(source.amount)}</Text>
            </Group>
          ))}
          {entry.receipt && <Alert>{t('live.receiptUnavailable')}</Alert>}
          {needsReconciliation && <Alert color="yellow">{t('live.reconciliation')}</Alert>}
          {data && (canReconcile || permissions.includes('reports.read')) && <LiveReconciliationQueue
            generation={generation} writable={canReconcile && !attempt && !busy} order={data} refresh={refresh} />}
          {(pending || unresolved) && <Text role="status">{t('live.awaiting')}</Text>}
          {intent?.status === 'EXPIRED' && <Text role="status">{t('live.expired')}</Text>}
          {intent?.status === 'SUCCEEDED' && <Alert color="green">{t('live.qrConfirmed', {
            id: intent.transactionId, amount: money(intent.amount),
          })}</Alert>}
          {liveQr && qrVisible && !needsReconciliation && <Stack>
            <LiveQr payload={liveQr.qrPayload} label={t('qr.image')} className={classes.qrImage} />
            <Text>{money(liveQr.amount)}</Text>
            <Text>{t('display.content', { content: liveQr.transferContent })}</Text>
            <Text>{t('live.expires', { time: vietnamDateTime(liveQr.expiresAt) })}</Text>
          </Stack>}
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
          {canCollect && !qrRequest && <Stack>
            <Group align="end">
            <TextInput label={t('cash.received')} inputMode="numeric" value={input} disabled={busy}
              onChange={(event) => setInput(event.currentTarget.value)} />
            <Button loading={busy} disabled={tender === null || tender < data.dueAmount} onClick={() => void submit(false)}>
              {t('cash.confirm')}
            </Button>
            </Group>
            {preview !== null && <Text role="status">{t('cash.change')}: {money(preview)}</Text>}
          </Stack>}
          {qrRequest && !attempt && !entry.receipt && <Button variant="outline" loading={busy}
            disabled={!data || pending || unresolved || needsReconciliation || query.isError}
            onClick={() => void requestQr(true)}>{t('live.recoverQr')}</Button>}
          {canCollect && !qrRequest &&
            <Button variant="light" loading={busy} onClick={() => void requestQr(false)}>{t('qr.create')}</Button>}
          <Group>
            <Button variant="default" disabled={!displaySource}
              onClick={() => displaySource && window.open(customerDisplayPath(displaySource), customerDisplayWindow(displaySource))}>
              {t('display.open')}
            </Button>
            <Button variant="subtle" onClick={() => void query.refetch()}>{t('live.refresh')}</Button>
            <Button component={Link} href={back} variant="default">{t(entry.from === 'rental' ? 'live.backToRental' : 'backToPos')}</Button>
          </Group>
        </Stack>
      </Paper>
    </>
  );
}
