'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { PaymentSummary } from '../schemas/payment.schema';

/** BH06NewOrder: the result of paying a takeaway order (D26). */
export function PaymentResultDialog({ summary, onClose, extraAction }: { summary: PaymentSummary | null; onClose: () => void; extraAction?: ReactNode }) {
  const { t } = useTranslation('payments');
  const formatMoney = useFormatMoney();
  return (
    <Modal opened={summary !== null} onClose={onClose} size={640} centered title={t('result.title')} closeButtonProps={{ 'aria-label': t('close') }}>
      {summary && (
        <Stack gap="md">
          <Text fw={600}>{summary.order.code} · {t('result.takeaway')} · {formatMoney(summary.lastPayment?.amount ?? summary.amounts.total)}</Text>
          <Text size="sm" c="dimmed">{t('result.note')}</Text>
          <Group justify="flex-end" gap="sm">
            {extraAction}
            <Button component={Link} href={`/portal/preparation?order=${summary.order.id}`} variant="default" size="sm">{t('result.preparation')}</Button>
            <Button component={Link} href="/portal/sales?new=takeaway" size="sm" data-autofocus>{t('result.newTakeaway')}</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
