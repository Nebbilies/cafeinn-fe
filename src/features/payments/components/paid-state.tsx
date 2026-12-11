'use client';

import type { ReactNode } from 'react';
import { Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { paymentMethodKey } from '../payment-view';
import type { PaymentSummary } from '../schemas/payment.schema';

/** D16: a paid order opens this instead of the collect panel (Figma BH04CounterReceipt wording). */
export function PaidState({ summary, actions }: { summary: PaymentSummary; actions?: ReactNode }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  const last = summary.lastPayment;
  return (
    <Stack gap="xs" role="status">
      <Text fw={600}>{t('paid.title', { code: summary.order.code })}</Text>
      <Text size="sm" c="dimmed">{t('paid.note')}</Text>
      {last && <Text size="sm">{t('paid.collected', { method: t(paymentMethodKey(last.method)), amount: formatMoney(last.amount) })}</Text>}
      {actions}
    </Stack>
  );
}
