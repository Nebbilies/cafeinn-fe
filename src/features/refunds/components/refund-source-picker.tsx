'use client';

import { Radio, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { sourceKindKey } from '../refund-view';
import type { RefundSource } from '../schemas/refund.schema';
import classes from './refunds.module.css';

/** BH07 sources (F2): each shows collected, refunded, held and refundable; one with nothing left is disabled. */
export function RefundSourcePicker({ sources, value, disabled, onChange }: {
  sources: RefundSource[]; value: number | null; disabled: boolean; onChange: (allocationId: number) => void;
}) {
  const { t } = useTranslation('refunds');
  const formatMoney = useFormatMoney();
  return (
    <Radio.Group label={t('request.source')} withAsterisk value={value === null ? null : String(value)} onChange={(next) => onChange(Number(next))}>
      <Stack gap="xs" mt="xs">
        {sources.map((source) => (
          <Radio.Card key={source.allocationId} value={String(source.allocationId)} className={classes.source} disabled={disabled || source.refundable === 0}>
            <Stack gap={4}>
              <Text size="sm" fw={600}>{t(sourceKindKey(source.kind))} · {source.label}</Text>
              <span className={classes.amounts}>
                <span>{t('request.amounts.collected', { amount: formatMoney(source.collected) })}</span>
                <span>{t('request.amounts.refunded', { amount: formatMoney(source.refunded) })}</span>
                <span>{t('request.amounts.held', { amount: formatMoney(source.held) })}</span>
                <strong>{t('request.amounts.refundable', { amount: formatMoney(source.refundable) })}</strong>
              </span>
            </Stack>
          </Radio.Card>
        ))}
      </Stack>
    </Radio.Group>
  );
}
