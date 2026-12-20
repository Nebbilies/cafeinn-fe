'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Badge, Button, Group, Loader, Modal, SegmentedControl, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { CollectionRefundAction } from '@/features/refunds';
import { OpenShiftLink } from '@/features/shifts';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { paymentErrorKey } from '../api/payments.queries';
import { usePayment } from '../hooks/use-payment';
import { useRecheckPayment } from '../hooks/use-payment-mutations';
import { paymentMethodKey, paymentStateKey, reconcileView } from '../payment-view';
import type { PaymentResult } from '../schemas/payment.schema';
import classes from './payments.module.css';

type ReconcileDialogProps = {
  paymentId: number | null;
  onClose: () => void;
  /** B3: another unresolved collection of the same order was chosen. */
  onSelect: (paymentId: number) => void;
  onSettled: (result: PaymentResult) => void;
};

/** BH05Reconcile: the collection in reconciliation, and a recheck only where it can settle (P7, P15, D22). */
export function ReconcileDialog({ paymentId, onClose, onSelect, onSettled }: ReconcileDialogProps) {
  const { t } = useTranslation('payments');
  const query = usePayment(paymentId);
  const detail = paymentId !== null && query.data?.payment.id === paymentId ? query.data : null;
  const content = () => {
    if (query.isError && !detail) {
      return (
        <Stack gap="sm" align="flex-start" role="alert">
          <Text size="sm">{t(paymentErrorKey(query.error))}</Text>
          <Button variant="default" size="sm" onClick={() => query.refetch()}>{t('retry')}</Button>
        </Stack>
      );
    }
    if (!detail) return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
    return (
      <Stack gap="md">
        {detail.summary.unresolvedPayments.length > 1 && (
          <SegmentedControl
            fullWidth
            aria-label={t('reconcile.choose')}
            value={String(detail.payment.id)}
            onChange={(value) => onSelect(Number(value))}
            data={detail.summary.unresolvedPayments.map((item) => ({
              value: String(item.id), label: item.code,
            }))}
          />
        )}
        {/* A new key per collection: its own request id and error. */}
        <ReconcileBody key={detail.payment.id} detail={detail} onClose={onClose} onSettled={onSettled} />
      </Stack>
    );
  };
  return (
    <Modal opened={paymentId !== null} onClose={onClose} size={640} centered title={t('reconcile.dialogTitle')} closeButtonProps={{ 'aria-label': t('close') }}>
      {content()}
    </Modal>
  );
}

function ReconcileBody({ detail, onClose, onSettled }: { detail: NonNullable<ReturnType<typeof usePayment>['data']>; onClose: () => void; onSettled: (result: PaymentResult) => void }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const recheck = useRecheckPayment();
  const [error, setError] = useState<string | null>(null);
  const [shiftClosed, setShiftClosed] = useState(false);
  const sending = useRef(false);
  const requestId = useRef<string | null>(null);
  const { payment, summary } = detail;
  const view = reconcileView(payment);
  const inReconciliation = payment.status === 'NEEDS_RECONCILIATION';
  const orderState = view.recheck && inReconciliation ? t('reconcile.notSynced') : t(paymentStateKey(summary.paymentState));
  const rows: [string, ReactNode][] = [
    [t('reconcile.code'), payment.code],
    [t('reconcile.method'), t(paymentMethodKey(payment.method))],
    [t('reconcile.amount'), formatMoney(payment.amount)],
    ...(payment.reconciliationReason === 'AMOUNT_MISMATCH' && summary.amounts.due !== payment.amount
      ? [[t('collect.due'), formatMoney(summary.amounts.due)] as [string, ReactNode]] : []),
    ...(view.showReported && payment.reportedAmount !== null ? [[t('reconcile.reported'), formatMoney(payment.reportedAmount)] as [string, ReactNode]] : []),
    [t('reconcile.shift'), payment.shift.code],
    ...(payment.bankReference ? [[t('reconcile.bankReference'), payment.bankReference] as [string, ReactNode]] : []),
    [t('reconcile.orderState'), orderState],
  ];

  const submit = () => {
    if (sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    recheck.mutateAsync({ orderId: summary.order.id, paymentId: payment.id, requestId: requestId.current })
      .then((result) => { requestId.current = null; onSettled(result); })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError) requestId.current = null;
        setShiftClosed(caught instanceof ApiError && caught.code === 'SHIFT_NOT_OPEN');
        setError(t(paymentErrorKey(caught)));
      })
      .finally(() => { sending.current = false; });
  };

  return (
    <Stack gap="md">
      <Group gap="sm">
        <Badge color="var(--cafe-status-warning)" variant="light">{t('reconcile.badge')}</Badge>
        <Text fw={600}>{t(view.titleKey)}</Text>
      </Group>
      <Text size="sm">{t(view.reasonKey)}</Text>
      <dl className={classes.facts}>
        {rows.map(([label, value]) => <div key={label} className={classes.fact}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <Text size="sm" c="dimmed">{t('reconcile.received')}</Text>
      {error && <Text className={classes.error} role="alert">{error}{shiftClosed && <> <OpenShiftLink /></>}</Text>}
      {inReconciliation && !view.recheck && <Text size="sm">{t('reconcile.managerNeeded')}</Text>}
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={onClose} data-autofocus>{t('reconcile.backToOrder')}</Button>
        {inReconciliation && (view.recheck
          ? <Button size="sm" loading={recheck.isPending} onClick={submit}>{t('reconcile.recheck')}</Button>
          : <CollectionRefundAction payment={payment} orderId={summary.order.id} />)}
      </Group>
    </Stack>
  );
}
