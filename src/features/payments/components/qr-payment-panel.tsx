'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { paymentErrorKey } from '../api/payments.queries';
import { useCancelPayment, useRequestQr } from '../hooks/use-payment-mutations';
import { collectState, elapsedClock } from '../payment-view';
import type { PaymentDetail, PaymentResult, PaymentSummary } from '../schemas/payment.schema';
import classes from './payments.module.css';

/** The current time, updated every second while the QR waits. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

type QrPaymentPanelProps = {
  summary: PaymentSummary;
  /** The pending request, while one exists (polled by the page, P11). */
  pending: PaymentDetail | null;
  onCancelled: (result: PaymentResult) => void;
};

/** BH05QR: request a QR (P8), wait for the bank (P11), or cancel the request (P12). No manual confirmation (P9). */
export function QrPaymentPanel({ summary, pending, onCancelled }: QrPaymentPanelProps) {
  const { t } = useTranslation('payments');
  const reasonId = useId();
  const requestQr = useRequestQr();
  const cancel = useCancelPayment();
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const requestId = useRef<string | null>(null);

  // A request id is reused only by a retry after a network error.
  const run = <T,>(action: (id: string) => Promise<T>, done: (result: T) => void) => {
    if (sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    action(requestId.current)
      .then((result) => { requestId.current = null; done(result); })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError) requestId.current = null;
        setError(t(paymentErrorKey(caught)));
      })
      .finally(() => { sending.current = false; });
  };

  if (pending?.qr && pending.payment.status === 'PENDING') {
    const { payment, qr } = pending;
    return (
      <>
        <PendingQr payment={payment} qr={qr} />
        {error && <Text className={classes.error} role="alert">{error}</Text>}
        <Button
          fullWidth
          variant="default"
          loading={cancel.isPending}
          onClick={() => run((id) => cancel.mutateAsync({ orderId: summary.order.id, paymentId: payment.id, requestId: id }), onCancelled)}
        >
          {t('qr.cancel')}
        </Button>
      </>
    );
  }

  const state = collectState({ summary, method: 'BANK_TRANSFER', cash: null, running: requestQr.isPending });
  return (
    <>
      {error && <Text className={classes.error} role="alert">{error}</Text>}
      {state.reasonKey && state.disabled && !error && <Text id={reasonId} className={classes.reason}>{t(state.reasonKey)}</Text>}
      <Button
        fullWidth
        disabled={state.disabled}
        loading={requestQr.isPending}
        aria-describedby={state.disabled && state.reasonKey ? reasonId : undefined}
        onClick={() => run((id) => requestQr.mutateAsync({ orderId: summary.order.id, expectedAmount: summary.amounts.due, requestId: id }), () => undefined)}
      >
        {t('qr.create')}
      </Button>
    </>
  );
}

function PendingQr({ payment, qr }: { payment: PaymentDetail['payment']; qr: NonNullable<PaymentDetail['qr']> }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const now = useNow();
  return (
    <section className={classes.qr} aria-label={t('qr.title')}>
      {/* A data URL from the server (D27); next/image adds nothing for it. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL from the server (D27) */}
      <img className={classes.qrImage} src={qr.imageDataUrl} alt={t('qr.image')} />
      <Text size="xs" c="dimmed">{t('qr.illustrative')}</Text>
      <dl className={`${classes.facts} ${classes.fullWidth}`}>
        <div className={classes.fact}><dt>{t('qr.content')}</dt><dd>{qr.transferContent}</dd></div>
        <div className={classes.fact}><dt>{t('qr.amount')}</dt><dd>{formatMoney(qr.amount)}</dd></div>
        <div className={classes.fact}><dt>{t('qr.account')}</dt><dd>{qr.accountLabel}</dd></div>
      </dl>
      <Text size="sm" fw={600} role="status">{t('qr.waiting', { elapsed: elapsedClock(payment.createdAt, now) })}</Text>
      <Text size="xs" c="dimmed">{t('qr.note')}</Text>
    </section>
  );
}
