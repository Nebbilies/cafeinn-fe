'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Group, Loader, Paper, SegmentedControl, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { OpenShiftLink } from '@/features/shifts';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { paymentDemoEnabled } from '../api/payments.api';
import { paymentErrorKey } from '../api/payments.queries';
import { buildSnapshot, customerDisplayPath, customerDisplayWindow } from '../customer-display';
import { useCustomerDisplayPublisher } from '../hooks/use-customer-display-publisher';
import { usePayment } from '../hooks/use-payment';
import { refreshAfterPayment } from '../hooks/use-payment-mutations';
import { usePaymentSummary } from '../hooks/use-payment-summary';
import {
  effectiveMethod, followSummary, handoverPaymentState, livePaymentSourceAllowed, noWatch, observePayment, parsePaymentEntry, paymentStateKey, paymentTitle, reconcileTarget, returnPath,
  type PaymentEntry,
} from '../payment-view';
import type { Payment, PaymentDetail, PaymentMethod, PaymentSummary } from '../schemas/payment.schema';
import { BankSimulatorMenu } from './bank-simulator-menu';
import { CashPaymentForm } from './cash-payment-form';
import { PaidState } from './paid-state';
import { PaymentResultDialog } from './payment-result-dialog';
import { PaymentSources } from './payment-sources';
import { LivePaymentPage } from './live-payment-page';
import { liveOrdersEnabled, liveRoomsEnabled } from '@/shared/config/env';
import { QrPaymentPanel } from './qr-payment-panel';
import { ReceiptDialog, type ReceiptTarget } from './receipt-dialog';
import { ReconcileDialog } from './reconcile-dialog';
import classes from './payments.module.css';

/** BH05 "Thanh toán" for the order in `?order=<id>` (D13). */
export function PaymentPage({ liveOnly = false }: { liveOnly?: boolean }) {
  const { t } = useTranslation('payments');
  const params = useSearchParams();
  const entry = parsePaymentEntry(params);
  if (!entry || (liveOnly && entry.source !== 'live')) {
    return (
      <>
        <PortalPageHeader title={t('pageTitle')} />
        <Stack p="xl" gap="sm" align="flex-start" role="alert">
          <Text size="sm">{t('invalidLink')}</Text>
          <Button component={Link} href="/portal/sales" variant="default" size="sm">{t('backToPos')}</Button>
        </Stack>
      </>
    );
  }
  // Navigation between handover links for the same order must also reset the initial selection.
  const screenKey = `${entry.orderId}:${entry.paymentId === undefined ? 'order' : entry.paymentId}`;
  if (entry.source === 'live') {
    return livePaymentSourceAllowed(entry, liveRoomsEnabled, liveOrdersEnabled)
      ? <LivePaymentPage key={screenKey} entry={entry} />
      : <Button component={Link} href="/portal/sales">{t('backToPos')}</Button>;
  }
  if (!entry.source && (liveOrdersEnabled || liveRoomsEnabled)) {
    return <Button component={Link} href="/portal/sales">{t('backToPos')}</Button>;
  }
  return <PaymentScreen key={screenKey} entry={entry} />;
}

function PaymentScreen({ entry }: { entry: PaymentEntry }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const client = useQueryClient();
  const router = useRouter();
  const query = usePaymentSummary(entry.orderId);
  const summary = query.data;
  const [selected, setSelected] = useState<PaymentMethod>('CASH');
  const method = effectiveMethod(selected, summary);
  const [reconcileId, setReconcileId] = useState<number | null>(null);
  const [result, setResult] = useState<PaymentSummary | null>(null);
  // BH06; `leave` closes it back to the entry context (after a collection or a `?receipt=1` link).
  const [receipt, setReceipt] = useState<(ReceiptTarget & { leave: boolean }) | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = () => setToast(null);
  // The request BH05 waits for; polled every 3 s while pending, also in a background tab (P11, D5).
  const activeId = summary?.activePayment?.id ?? null;
  // A request that settles is kept until its result is shown, even if the summary moved on (PR #15 B3).
  const [watch, setWatch] = useState(noWatch);
  // The settled detail whose result was shown; the effect below writes it to the cache.
  const [outcome, setOutcome] = useState<PaymentDetail | null>(null);
  const followed = followSummary(watch, summary);
  const watched = usePayment(followed.id);
  const pendingDetail = watched.data && watched.data.payment.id === activeId && watched.data.payment.status === 'PENDING' ? watched.data : null;
  // D7, CD2: the customer display follows this screen.
  const displaySource = useCustomerDisplayPublisher(buildSnapshot({ summary, method, qr: pendingDetail?.qr ?? null, t: (key, values) => t(key, values ?? {}) }));

  /** A collection settled (cash, webhook or recheck) or went to reconciliation. */
  // The React Compiler memoizes these handlers.
  const showOutcome = (payment: Payment, after: PaymentSummary) => {
    if (payment.status === 'NEEDS_RECONCILIATION') { setReconcileId(payment.id); return; }
    if (payment.status !== 'CONFIRMED') return;
    // D8: BH06 opens with the receipt; a takeaway order shows BH06NewOrder first (D26).
    if (after.order.serviceType === 'TAKEAWAY') setResult(after);
    else setReceipt({ orderId: after.order.id, paymentId: payment.id, method: payment.method, leave: true });
  };

  // P11: when the polled request leaves PENDING, its result shows once, without a reload.
  const step = watched.data ? observePayment(followed, watched.data.payment) : { watch: followed, settled: false };
  if (step.watch !== watch) setWatch(step.watch);
  if (step.settled && watched.data && watched.data !== outcome) {
    setOutcome(watched.data);
    showOutcome(watched.data.payment, watched.data.summary);
  }
  useEffect(() => {
    if (outcome) refreshAfterPayment(client, outcome);
  }, [outcome, client]);

  // Once, when the order first loads: BH05Reconcile for an order in reconciliation, or BH06 for
  // a `?receipt=1` reprint link of a paid order (D15).
  const [autoChecked, setAutoChecked] = useState(false);
  const [handoverUnavailable, setHandoverUnavailable] = useState(false);
  const handoverReady = query.isFetchedAfterMount && !query.isError;
  if (!autoChecked && summary && (entry.paymentId === undefined || handoverReady)) {
    setAutoChecked(true);
    if (entry.paymentId !== undefined) {
      const target = handoverPaymentState(entry.paymentId, summary);
      if (target === 'reconcile') setReconcileId(entry.paymentId);
      if (target === 'unavailable') setHandoverUnavailable(true);
    } else if (summary.paymentState === 'NEEDS_RECONCILIATION' && reconcileTarget(summary) !== null) {
      setReconcileId(reconcileTarget(summary));
    } else if (entry.receipt && summary.paymentState === 'PAID' && summary.lastPayment) {
      setReceipt({ orderId: summary.order.id, paymentId: summary.lastPayment.id, method: summary.lastPayment.method, leave: true });
    }
  }

  const title = summary ? paymentTitle(summary.order) : null;
  const back = returnPath(entry, summary);
  const viewReceipt = (paid: PaymentSummary, leave = false) => {
    if (paid.lastPayment) setReceipt({ orderId: paid.order.id, paymentId: paid.lastPayment.id, method: paid.lastPayment.method, leave });
  };

  const body = () => {
    if (query.isError && !summary) {
      return (
        <Stack p="xl" gap="sm" align="flex-start" role="alert">
          <Text size="sm">{t(paymentErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('retry')}</Button>
        </Stack>
      );
    }
    if (!summary) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
    // B3: every collection still in reconciliation is reachable, also next to a pending QR.
    const target = summary.unresolvedPayments.find((payment) => payment.id === reconcileTarget(summary));
    const reconcileButton = target && (
      <Alert color="var(--cafe-status-warning)" variant="light" icon={<CafeIcon name="info" size={18} />} p="xs">
        <Stack gap={6} align="flex-start">
          <Text size="sm">{t('reconcile.notice', { code: target.code })}</Text>
          <Button size="xs" variant="default" onClick={() => setReconcileId(target.id)}>{t('reconcile.open')}</Button>
        </Stack>
      </Alert>
    );
    return (
      <div className={classes.workspace}>
        <PaymentSources summary={summary} />
        <Stack gap="md">
          {handoverUnavailable && (
            <Alert variant="light" color="var(--cafe-status-warning)" icon={<CafeIcon name="info" size={18} />} role="status">
              {t('handoverUnavailable')}
            </Alert>
          )}
          {entry.paymentId !== undefined && !autoChecked && query.isError && (
            <Alert variant="light" color="var(--cafe-status-warning)" role="alert">
              <Stack gap="xs" align="flex-start">
                <Text size="sm">{t(paymentErrorKey(query.error))}</Text>
                <Button variant="default" size="xs" onClick={() => query.refetch()}>{t('retry')}</Button>
              </Stack>
            </Alert>
          )}
          <Paper withBorder radius="md" className={classes.panel} component="section" aria-label={t('collect.due')}>
            {collectPanel(summary)}
            {reconcileButton}
          </Paper>
          {paymentDemoEnabled && <BankSimulatorMenu orderId={summary.order.id} />}
        </Stack>
      </div>
    );
  };

  /** The right panel: the paid state, a cancelled order, or the amount due with the collect actions. */
  const collectPanel = (summary: PaymentSummary) => {
    if (summary.paymentState === 'PAID') {
      return (
        <PaidState
          summary={summary}
          actions={summary.lastPayment && (
            <Button size="sm" variant="default" onClick={() => viewReceipt(summary)}>{t('receipt.view')}</Button>
          )}
        />
      );
    }
    if (summary.paymentState === 'CANCELLED') return <Text size="sm">{t('collect.cancelledOrder')}</Text>;
    return (
      <>
        <div className={classes.due}>
          <span>{t('collect.due')}</span>
          <span className={classes.dueAmount}>{formatMoney(summary.amounts.due)}</span>
        </div>
        {summary.shift === null && (
          <Alert color="var(--cafe-status-warning)" variant="light" icon={<CafeIcon name="info" size={18} />} p="xs">
            <Text size="sm">{t('collect.shiftClosed')} <OpenShiftLink /></Text>
          </Alert>
        )}
        {summary.paymentState !== 'NEEDS_RECONCILIATION' && (
          <>
            <SegmentedControl
              fullWidth
              aria-label={t('method.label')}
              value={method}
              onChange={(value) => setSelected(value as PaymentMethod)}
              data={[
                { value: 'CASH', label: t('method.CASH'), disabled: summary.paymentState === 'AWAITING_BANK' },
                { value: 'BANK_TRANSFER', label: t('method.BANK_TRANSFER') },
              ]}
            />
            {summary.paymentState === 'AWAITING_BANK' && <Text className={classes.reason}>{t('collect.qrPendingCash')}</Text>}
            {method === 'CASH'
              ? <CashPaymentForm summary={summary} onDone={({ payment, summary: after }) => showOutcome(payment, after)} />
              : (
                <QrPaymentPanel
                  summary={summary}
                  pending={pendingDetail}
                  onCancelled={({ payment }) => setToast({ id: Date.now(), text: t('qr.cancelled', { code: payment.code }) })}
                />
              )}
          </>
        )}
      </>
    );
  };

  return (
    <>
      <PortalPageHeader
        title={title ? t(title.key, title.values) : t('pageTitle')}
        context={summary ? `${summary.order.code} · ${t(paymentStateKey(summary.paymentState))}` : undefined}
        actions={(
          <Group gap="sm">
            <Button
              variant="default"
              size="sm"
              // A fixed window name: a second click focuses the same window.
              disabled={!displaySource}
              onClick={() => displaySource && window.open(customerDisplayPath(displaySource), customerDisplayWindow(displaySource))?.focus()}
            >
              {t('display.open')}
            </Button>
            <Button component={Link} href={back} variant="default" size="sm">{t('back')}</Button>
          </Group>
        )}
      />
      {body()}
      <ReconcileDialog
        paymentId={reconcileId}
        onClose={() => setReconcileId(null)}
        onSelect={setReconcileId}
        onSettled={({ payment, summary: after }) => {
          setReconcileId(null);
          setToast({ id: Date.now(), text: t('reconcile.settled', { code: payment.code }) });
          showOutcome(payment, after);
        }}
      />
      <PaymentResultDialog
        summary={result}
        onClose={() => setResult(null)}
        extraAction={result && (
          <Button variant="default" size="sm" onClick={() => { setResult(null); viewReceipt(result); }}>{t('result.viewReceipt')}</Button>
        )}
      />
      <ReceiptDialog
        boardFilters={entry.boardFilters}
        target={receipt}
        onClose={() => {
          if (receipt?.leave) router.push(back);
          setReceipt(null);
        }}
        onMessage={(text) => setToast({ id: Date.now(), text })}
      />
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}
