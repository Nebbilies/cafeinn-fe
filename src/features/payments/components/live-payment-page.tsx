'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Group, Paper, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '../../auth/api/auth.api';
import { orderKeys, preparationKeys, readLiveOrder } from '../../orders';
import { roomBookingKeys, roomRentalKeys } from '../../room-bookings';
import { useRoomRental } from '../../room-bookings/hooks/use-room-rental';
import { tableBoardPath } from '../../orders/table-sales-navigation';
import { OpenShiftLink, shiftKeys } from '../../shifts';
import { readLiveCurrentShift } from '../../shifts/api/current-shift-live.api';
import { PortalPageHeader } from '../../portal';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { collectLiveCash, createLiveQr, readLivePaymentSources } from '../api/payments-live.api';
import { livePaymentKeys } from '../api/payments-live.queries';
import { paymentErrorKey, sameSession } from '../api/payments.queries';
import { useLivePayment } from '../hooks/use-live-payment';
import { useCustomerDisplayPublisher } from '../hooks/use-customer-display-publisher';
import { buildLiveSnapshot, idleSnapshot, liveQrDeadline } from '../customer-display';
import { clearLivePaymentRecovery, dispatchCash, recoverCash, type CashAttempt } from '../payment-recovery';
import { dueAllocations } from '../payment-live-allocation';
import { canDisplayLiveQr, changePreview, formatCashInput, livePaymentPath, parsePastedCashInput, pasteCashInput, vietnamDateTime, type PaymentEntry } from '../payment-view';
import { liveCashInputSchema, type LiveCashResult, type LivePaymentSources } from '../schemas/payment-live.schema';
import { LiveQr, useQrVisibleUntil } from './live-qr';
import { LiveReconciliationQueue } from './live-reconciliation-queue';
import classes from './payments.module.css';
import { LiveSourceAction } from '@/features/refunds';
import { liveReceiptsEnabled, liveRefundsEnabled } from '@/shared/config/env';
import { LiveReceiptDialog } from './live-receipt-dialog';
import { receiptCanIssue, type ReceiptCollection, type ReceiptTarget } from '../api/receipt-live.api';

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
  return <LiveCashScreen key={`${session.sessionGeneration}:${entry.orderId}:${entry.rentalId ?? ""}`} entry={entry} generation={session.sessionGeneration}
    storageScope={session.sessionId ?? session.loginMarker ?? session.sessionGeneration} />;
}

function LiveCashScreen({ entry, generation, storageScope }: { entry: PaymentEntry; generation: string; storageScope: string }) {
  const { t, i18n } = useTranslation('payments');
  const money = useFormatMoney();
  const client = useQueryClient();
  const orderId = entry.orderId;
  const rentalId = entry.from === 'rental' ? entry.rentalId : undefined;
  const key = `cafeinn.live-cash.${storageScope}.${orderId}`;
  const watchKey = `cafeinn.live-qr.${storageScope}.${orderId}`;
  const operationKey = watchKey + '.request';
  useEffect(() => {
    try { clearLivePaymentRecovery(sessionStorage, storageScope); } catch { /* Storage can be unavailable. */ }
  }, [storageScope]);
  const [watch, setWatch] = useState<number | null>(() => entry.transactionId ?? (Number(readSaved(watchKey)) || null));
  const [qrRequest, setQrRequest] = useState<string | null>(() => readSaved(operationKey));
  const includeReceiptEvidence = liveReceiptsEnabled && rentalId !== undefined && watch !== null;
  const query = useLivePayment(orderId, watch, includeReceiptEvidence);
  const orderDetail = useQuery({
    queryKey: livePaymentKeys.orderDetail(generation, orderId),
    queryFn: ({ signal }) => readLiveOrder(orderId, signal),
    enabled: query.data !== undefined,
  });
  const write = useMutation({
    // Collection requires an explicit cashier action, even after reconnect.
    networkMode: 'always',
    retry: false,
    mutationFn: (cashAttempt: CashAttempt) => dispatchCash(cashAttempt, {
      canSend: () => onlineManager.isOnline() && sameSession(client, generation),
      readShiftId: async () => (await readLiveCurrentShift())?.id ?? null,
      send: collectLiveCash,
    }),
  });
  const [attempt, setAttempt] = useState(() => storedAttempt(key, orderId));
  const [input, setInput] = useState('');
  const [invalidPaste, setInvalidPaste] = useState(false);
  const [failedQrCheck, setFailedQrCheck] = useState<number | null>(null);
  const [qrCheckRevision, setQrCheckRevision] = useState(0);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<LiveCashResult>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const data = query.data;
  const parsedTender = parsePastedCashInput(input);
  const tender = invalidPaste ? null : parsedTender;
  const preview = data ? changePreview(data.dueAmount, tender) : null;
  const intent = data?.qrIntent;
  const adopt = watch === null && intent?.status === 'PENDING' ? intent.transactionId : null;
  if (adopt !== null) setWatch(adopt);
  useEffect(() => { save(watchKey, watch === null ? null : String(watch)); }, [watch, watchKey]);
  const pending = intent?.status === 'PENDING';
  const unresolved = watch !== null && !intent;
  const missingQr = unresolved && query.isSuccess && query.isFetchedAfterMount && intent === null;
  useEffect(() => {
    if (watch === null || !missingQr) return;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && sameSession(client, generation);
    void client.invalidateQueries({ queryKey: [...livePaymentKeys.session(generation), 'reconciliation'] });
    void readLivePaymentSources(orderId, undefined, controller.signal).then((fresh) => {
      if (!isCurrent()) return;
      const targeted = client.getQueryData<LivePaymentSources>(
        livePaymentKeys.sources(generation, orderId, watch, includeReceiptEvidence),
      );
      if (targeted?.qrIntent) return;
      const nextWatch = fresh.qrIntent?.transactionId ?? null;
      client.setQueryData(livePaymentKeys.sources(generation, orderId, nextWatch), fresh);
      setFailedQrCheck(null);
      setWatch(nextWatch);
      save(watchKey, nextWatch === null ? null : String(nextWatch));
      const url = new URL(window.location.href);
      if (nextWatch !== watch && url.searchParams.get('transactionId') === String(watch)) {
        url.searchParams.delete('transactionId');
        window.history.replaceState(null, '', url);
      }
    }, () => {
      if (isCurrent()) setFailedQrCheck(watch);
    });
    return () => controller.abort();
  }, [client, generation, includeReceiptEvidence, missingQr, orderId, qrCheckRevision, watch, watchKey]);
  const needsReconciliation = Boolean(data?.reconciliationTransactions.length || intent?.status === 'RECONCILIATION_REQUIRED');
  const liveQr = intent && !query.isError && canDisplayLiveQr(data, intent.status) ? {
    qrPayload: intent.qrPayload, transferContent: intent.transferContent, amount: intent.amount,
    expiresAt: intent.expiresAt, freshUntil: query.dataUpdatedAt + 12_000,
  } : null;
  const qrVisible = useQrVisibleUntil(liveQr ? liveQrDeadline(liveQr) : undefined);
  const displayState = needsReconciliation ? 'NEEDS_RECONCILIATION' : data?.status === 'PAID' ? 'PAID'
    : pending || unresolved ? 'AWAITING_BANK' : 'UNPAID';
  const openCustomerDisplay = useCustomerDisplayPublisher(data && data.status !== 'CANCELLED' ? buildLiveSnapshot({
    data, detail: orderDetail.isError ? undefined : orderDetail.data, state: displayState,
    qr: qrVisible ? liveQr : null, t: (key) => t(key),
  }) : idleSnapshot);

  const terminal = intent && !pending ? `${intent.transactionId}:${intent.status}` : null;
  useEffect(() => {
    if (!terminal) return;
    void client.invalidateQueries({ queryKey: shiftKeys.live(generation) });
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
    void client.invalidateQueries({ queryKey: shiftKeys.live(generation) });
    void client.invalidateQueries({ queryKey: livePaymentKeys.session(generation) });
    void client.invalidateQueries({ queryKey: orderKeys.all });
    void client.invalidateQueries({ queryKey: preparationKeys.all });
    void client.invalidateQueries({ queryKey: roomRentalKeys.all });
    void client.invalidateQueries({ queryKey: roomBookingKeys.schedule });
    void client.invalidateQueries({ queryKey: roomBookingKeys.bookings });
    void client.invalidateQueries({ queryKey: roomBookingKeys.availability });
  }

  function refreshStatus() {
    if (missingQr) {
      setFailedQrCheck(null);
      setQrCheckRevision((revision) => revision + 1);
    }
    refresh();
  }

  function show(value: LiveCashResult, shiftId: number) {
    if (!sameSession(client, generation)) return;
    retain(null);
    setReconciledReceipt(undefined);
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
          send: (cashAttempt) => write.mutateAsync(cashAttempt),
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
        const collected = await write.mutateAsync(next);
        if (collected) show(collected, shift.id);
        else if (sameSession(client, generation)) setError('live.verifyReceipt');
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
    if (sending.current || attempt || pending || unresolved || needsReconciliation || recover !== Boolean(qrRequest)) return;
    const requestKey = recover ? qrRequest : crypto.randomUUID();
    if (!requestKey) return;
    sending.current = true;
    setBusy(true);
    setError(undefined);
    let sent = false;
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
      sent = true;
      const next = await createLiveQr(orderId, requestKey);
      if (!sameSession(client, generation)) return;
      save(operationKey, null);
      setQrRequest(null);
      save(watchKey, String(next.transactionId));
      setWatch(next.transactionId);
      refresh();
    } catch (cause) {
      if (sameSession(client, generation)) {
        // The backend checks replays before checking the QR configuration. A
        // configuration rejection means this request did not create an intent.
        if (sent && cause instanceof ApiError && ((!recover && cause.status < 500) || cause.code === 'PAYMENT_QR_UNAVAILABLE')) {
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
  const confirmed = data?.status === 'PAID';
  const receiptKey = `cafeinn.live-receipt.${storageScope}.${orderId}.${entry.rentalId ?? 'pos'}`;
  const [savedReceiptTarget, setSavedReceiptTarget] = useState(() => {
    if (!liveReceiptsEnabled) return undefined;
    const id = Number(readSaved(receiptKey));
    return Number.isSafeInteger(id) && id > 0 ? id : undefined;
  });
  const [receiptTransaction, setReceiptTransaction] = useState<number>();
  const [reconciledReceipt, setReconciledReceipt] = useState<ReceiptCollection>();
  const qrCollection = intent?.status === 'SUCCEEDED' && intent.orderId === orderId && intent.transactionId === watch
    ? { transactionId: intent.transactionId, rentalIds: intent.confirmedRentalIds }
    : undefined;
  const verifiedCollection: ReceiptCollection | undefined = reconciledReceipt ?? (result ? {
    transactionId: result.transactionId,
    rentalIds: result.transaction.allocations.flatMap((allocation) =>
      allocation.roomRentalId !== null && allocation.amount > 0 ? [allocation.roomRentalId] : []),
  } : qrCollection);
  const verifiedTransaction = verifiedCollection?.transactionId;
  const receiptTarget = verifiedTransaction ?? savedReceiptTarget;
  const isOtherRentalSource = rentalId !== undefined && verifiedCollection?.rentalIds !== undefined
    && !verifiedCollection.rentalIds.includes(rentalId);
  const selectedReceipt: ReceiptTarget | undefined = receiptTransaction
    ? { transactionId: receiptTransaction, orderId, rentalId }
    : undefined;

  function openReceipt() {
    if (!receiptTarget || isOtherRentalSource) return;
    if (verifiedTransaction) {
      save(receiptKey, String(verifiedTransaction));
      setSavedReceiptTarget(verifiedTransaction);
    }
    setReceiptTransaction(receiptTarget);
  }
  const collected = result !== undefined || intent?.status === 'SUCCEEDED';
  const statusColor = data?.status === 'CANCELLED' ? 'neutral'
    : needsReconciliation ? 'warning' : confirmed ? 'success' : pending || unresolved ? 'warning' : 'info';
  const statusLabel = data?.status === 'CANCELLED' ? t('state.CANCELLED')
    : unresolved && !confirmed && !needsReconciliation ? t('live.qrChecking') : t(`state.${displayState}`);
  const cashError = invalidPaste || (input.trim() !== '' && tender === null);
  const showQrConfigError = canCollect && !qrRequest && error === 'apiErrors.PAYMENT_QR_UNAVAILABLE';
  const showActionPanel = canCollect || unresolved || Boolean(intent || result || error || attempt || qrRequest);
  const sources = data ? dueAllocations(data.sources) : [];
  return (
    <>
      {liveReceiptsEnabled && selectedReceipt && <LiveReceiptDialog key={selectedReceipt.transactionId}
        target={selectedReceipt} canIssue={receiptCanIssue(selectedReceipt, verifiedCollection)}
        close={() => setReceiptTransaction(undefined)} />}
      <PortalPageHeader title={t('pageTitle')} context={data?.orderCode} />
      <div className={classes.liveWorkspace}>
        <div className={classes.liveColumns}>
          <Paper withBorder className={classes.panel}>
            <Group justify="space-between" align="flex-start">
              <h2 className={classes.panelTitle}>{t('sources.title')}</h2>
              {data && <Badge color={statusColor} className={classes.statusBadge}>{statusLabel}</Badge>}
            </Group>
            {query.isPending && <Text role="status">{t('live.loading')}</Text>}
            {query.isError && <Alert color="error">{t(paymentErrorKey(query.error))}</Alert>}
            {data && <>
              <dl className={classes.totals}>
                {data.totalAmount !== data.dueAmount && <div className={classes.totalRow}>
                  <dt>{t('sources.total')}</dt><dd>{money(data.totalAmount)}</dd>
                </div>}
                {data.collectedAmount > 0 && <div className={classes.totalRow}><dt>{t('sources.paid')}</dt><dd>{money(data.collectedAmount)}</dd></div>}
                {sources.map((source) => (
                  <div className={classes.totalRow} key={`o${source.orderId}:e${source.eventSurchargeId}:r${source.roomRentalId}`}>
                    <dt>{t(source.orderId ? 'live.items' : source.eventSurchargeId ? 'live.surcharge' : 'live.room')}</dt>
                    <dd>{money(source.amount)}</dd>
                  </div>
                ))}
              </dl>
              <div className={classes.liveBalance}>
                <span>{t('live.balance')}</span>
                <strong>{money(data.dueAmount)}</strong>
              </div>
            </>}
            {liveReceiptsEnabled && isOtherRentalSource && <Alert color="info" icon={<CafeIcon name="info" />}>{t('liveReceipt.rentalNotCollected')}</Alert>}
            {liveReceiptsEnabled && receiptTarget && !isOtherRentalSource && <Button variant="default"
              onClick={openReceipt}>{t('receipt.view')}</Button>}
            {entry.receipt && (!liveReceiptsEnabled || !receiptTarget) && <Alert color="info">{t('live.receiptUnavailable')}</Alert>}
            {liveRefundsEnabled && data && <>
              {data.sources.eventSurcharges.map((line) => <LiveSourceAction
                key={`surcharge:${line.eventSurchargeId}`} action={{ kind: 'adjustment', due: data.status === 'OPEN' ? line.dueAmount : 0,
                  label: t('live.surcharge'), source: { eventSurchargeId: line.eventSurchargeId } }} />)}
              {data.sources.roomRentals.filter((line) => entry.from !== 'rental' || line.roomRentalId === entry.rentalId)
                .map((line) => <LiveSourceAction key={`rental:${line.roomRentalId}`}
                  action={{ kind: 'adjustment', due: data.status === 'OPEN' ? line.dueAmount : 0, label: t('live.room'), source: { roomRentalId: line.roomRentalId } }} />)}
            </>}
            {data?.status === 'CANCELLED' && <Text>{t('collect.cancelledOrder')}</Text>}
            {needsReconciliation && <Alert color="warning">{t('live.reconciliation')}</Alert>}
            {data && (canReconcile || permissions.includes('reports.read')) && <LiveReconciliationQueue
              generation={generation} writable={canReconcile && !attempt && !busy} order={data} refresh={refresh}
              onConfirmed={liveReceiptsEnabled ? (transactionId, rentalIds) => {
                setReconciledReceipt({ transactionId, rentalIds });
              } : undefined} />}
          </Paper>
          {data && showActionPanel && <Paper withBorder className={classes.panel}>
            <h2 className={classes.panelTitle}>{t(collected || confirmed ? 'live.resultTitle' : pending ? 'qr.title' : 'method.label')}</h2>
            {unresolved && <Alert color="warning" icon={<CafeIcon name="info" />}>
              {watch !== null && failedQrCheck === watch ? t('live.qrCheckFailed') : t('live.qrChecking')}
            </Alert>}
            {intent?.status === 'EXPIRED' && <Alert color="warning">{t('live.expired')}</Alert>}
            {intent?.status === 'SUCCEEDED' && <Alert color="success" role="status">{t('live.qrConfirmed', {
              id: intent.transactionId, amount: money(intent.amount),
            })}</Alert>}
            {liveQr && qrVisible && !needsReconciliation && <div className={classes.qr}>
              <LiveQr payload={liveQr.qrPayload} label={t('qr.image')} className={classes.qrImage} />
              <strong className={classes.paymentAmount}>{money(liveQr.amount)}</strong>
              <dl className={`${classes.facts} ${classes.qrFacts}`}>
                <div className={classes.fact}><dt>{t('qr.content')}</dt><dd>{liveQr.transferContent}</dd></div>
                <div className={classes.fact}><dt>{t('live.expiryLabel')}</dt><dd>{vietnamDateTime(liveQr.expiresAt)}</dd></div>
              </dl>
            </div>}
            {pending && !qrVisible && !needsReconciliation && <Text role="status">{t('live.awaiting')}</Text>}
            {error && !showQrConfigError && <Alert color="warning" icon={<CafeIcon name="info" />}>{t(error)} {error === 'apiErrors.SHIFT_NOT_OPEN' && <OpenShiftLink source="live"
              returnTo={livePaymentPath(entry.orderId, entry.from === 'rental' ? 'rental' : 'pos', entry.rentalId, entry.boardFilters)} />}</Alert>}
            {attempt && <Alert color="warning">
              <Stack gap="sm" align="flex-start">
                <Text>{t('live.verifyReceipt')}</Text>
                <Button variant="outline" loading={busy} onClick={() => void submit(true)}>{t('live.recover')}</Button>
              </Stack>
            </Alert>}
            {result && <Alert color="success" role="status">{t('live.cashResult', {
              id: result.transactionId, shift: result.transaction.receivedInShiftId, change: money(result.change),
            })}</Alert>}
            {canCollect && !qrRequest && <>
              <section className={classes.methodSection} aria-labelledby="live-cash-title">
                <h3 id="live-cash-title">{t('method.CASH')}</h3>
                <TextInput label={t('cash.received')} inputMode="numeric" autoComplete="off" value={input} disabled={busy}
                  error={cashError ? t('cash.invalid') : undefined}
                  onPaste={(event) => {
                    event.preventDefault();
                    const { value, selectionStart, selectionEnd } = event.currentTarget;
                    const amount = pasteCashInput(value, event.clipboardData.getData('text/plain'),
                      selectionStart ?? 0, selectionEnd ?? value.length);
                    setInvalidPaste(amount === null);
                    if (amount !== null) setInput(formatCashInput(amount, i18n.language));
                  }}
                  onChange={(event) => { setInput(event.currentTarget.value); setInvalidPaste(false); }} />
                {preview !== null && <div className={classes.change} role="status">
                  <span>{t('cash.change')}</span><strong>{money(preview)}</strong>
                </div>}
                <Button loading={busy} disabled={tender === null || tender < data.dueAmount} onClick={() => void submit(false)}>
                  {t('cash.confirm')}
                </Button>
              </section>
              <section className={classes.methodSection} aria-labelledby="live-qr-title">
                <h3 id="live-qr-title">{t('method.BANK_TRANSFER')}</h3>
                {showQrConfigError && <Alert color="warning" icon={<CafeIcon name="info" />}>{t('apiErrors.PAYMENT_QR_UNAVAILABLE')}</Alert>}
                <Button variant="light" disabled={busy} onClick={() => void requestQr(false)}>{t('qr.create')}</Button>
              </section>
            </>}
            {qrRequest && !attempt && !entry.receipt && <Button variant="outline" loading={busy}
              disabled={pending || unresolved || needsReconciliation || query.isError}
              onClick={() => void requestQr(true)}>{t('live.recoverQr')}</Button>}
            {confirmed && !collected && <Text role="status">{t('state.PAID')}</Text>}
          </Paper>}
        </div>
        <Group className={classes.liveActions}>
          <Button variant="default" leftSection={<CafeIcon name="eye" />} onClick={openCustomerDisplay}>
            {t('display.open')}
          </Button>
          <Button variant="subtle" onClick={refreshStatus}>{t('live.refresh')}</Button>
          <Button component={Link} href={back} variant="default">{t(entry.from === 'rental' ? 'live.backToRental' : 'backToPos')}</Button>
        </Group>
      </div>
    </>
  );
}
