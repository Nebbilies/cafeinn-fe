'use client';

import { useId, useRef, useState } from 'react';
import { Button, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { paymentErrorKey } from '../api/payments.queries';
import { usePayCash } from '../hooks/use-payment-mutations';
import { changePreview, collectState, formatCashInput, parseCashInput, quickCashAmounts } from '../payment-view';
import type { PaymentResult, PaymentSummary } from '../schemas/payment.schema';
import classes from './payments.module.css';

/** BH05 cash: amount handed over, quick amounts, change preview and "Xác nhận thu tiền" (P3–P7). */
export function CashPaymentForm({ summary, onDone }: { summary: PaymentSummary; onDone: (result: PaymentResult) => void }) {
  const { t, i18n } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const reasonId = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const payCash = usePayCash();
  // The pending state renders a tick after mutate(), so a fast double click would collect twice.
  const sending = useRef(false);
  // One request id per user action; kept after a network error so the retry is the same action.
  const requestId = useRef<string | null>(null);
  const cash = parseCashInput(text);
  const invalid = text.trim() !== '' && cash === null;
  const due = summary.amounts.due;
  const change = changePreview(due, cash);
  const state = collectState({ summary, method: 'CASH', cash, running: payCash.isPending });
  const reasonKey = invalid ? 'cash.invalid' : state.reasonKey;

  const setAmount = (value: number | null) => {
    setText(formatCashInput(value, i18n.language));
    setError(null);
    requestId.current = null;
  };

  const submit = () => {
    if (state.disabled || cash === null || sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    payCash.mutateAsync({ orderId: summary.order.id, expectedAmount: due, cashReceived: cash, requestId: requestId.current })
      .then((result) => { requestId.current = null; onDone(result); })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError) requestId.current = null;
        setError(t(paymentErrorKey(caught)));
      })
      .finally(() => { sending.current = false; });
  };

  return (
    <>
      <TextInput
        label={t('cash.received')}
        inputMode="numeric"
        autoComplete="off"
        value={text}
        onChange={(event) => {
          // Thousands separators while typing; anything that is not an amount stays as typed and is flagged.
          const raw = event.currentTarget.value;
          const parsed = parseCashInput(raw);
          setText(parsed === null ? raw : formatCashInput(parsed, i18n.language));
          setError(null);
          requestId.current = null;
        }}
        error={invalid ? t('cash.invalid') : undefined}
        disabled={payCash.isPending}
      />
      <div className={classes.quickAmounts} role="group" aria-label={t('cash.quickAmounts')}>
        {quickCashAmounts(due).map((amount, index) => (
          <Button key={amount} size="xs" variant="default" disabled={payCash.isPending || due === 0} onClick={() => setAmount(amount)}>
            {index === 0 ? t('cash.exact') : formatMoney(amount)}
          </Button>
        ))}
      </div>
      <div className={classes.change} aria-live="polite">
        <span>{t('cash.change')}</span>
        <span>{change === null ? '—' : formatMoney(change)}</span>
      </div>
      {error && <Text className={classes.error} role="alert">{error}</Text>}
      {reasonKey && state.disabled && !error && <Text id={reasonId} className={classes.reason}>{t(reasonKey)}</Text>}
      <Button fullWidth disabled={state.disabled || invalid} loading={payCash.isPending} aria-describedby={state.disabled && reasonKey ? reasonId : undefined} onClick={submit}>
        {t('cash.confirm')}
      </Button>
    </>
  );
}
