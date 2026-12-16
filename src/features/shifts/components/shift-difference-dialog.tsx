'use client';

import { useState } from 'react';
import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { explanationError, signedMoney } from '../shift-view';
import { CashRow } from './cash-rows';
import classes from './shifts.module.css';

type ShiftDifferenceDialogProps = {
  opened: boolean;
  expected: number;
  counted: number;
  difference: number;
  explanation: string;
  sending: boolean;
  error: string | null;
  onExplanation: (text: string) => void;
  onConfirm: () => void;
  /** "Kiểm đếm lại": back to the form with every value kept. */
  onRecount: () => void;
};

/** BH11Difference: the mandatory explanation of a difference (S9). */
export function ShiftDifferenceDialog(props: ShiftDifferenceDialogProps) {
  const { t } = useTranslation('shifts');
  return (
    <Modal opened={props.opened} onClose={() => { if (!props.sending) props.onRecount(); }} size={480} centered title={t('difference.title')} closeButtonProps={{ 'aria-label': t('closeDialog') }}>
      <DifferenceForm {...props} />
    </Modal>
  );
}

function DifferenceForm({ expected, counted, difference, explanation, sending, error, onExplanation, onConfirm, onRecount }: ShiftDifferenceDialogProps) {
  const { t } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  const [checked, setChecked] = useState(false);
  const problem = explanationError(explanation);
  return (
    <Stack gap="md">
      <dl className={`${classes.rows} ${classes.cashFocus}`}>
        <CashRow label={t('cash.expected')}>{formatMoney(expected)}</CashRow>
        <CashRow label={t('cash.counted')}>{formatMoney(counted)}</CashRow>
        <CashRow label={t('cash.difference')} strong>{signedMoney(difference, formatMoney)}</CashRow>
      </dl>
      <Textarea
        label={t('difference.explanation')} withAsterisk autosize minRows={3} data-autofocus
        value={explanation} disabled={sending} error={checked && problem ? t(problem) : undefined}
        onChange={(event) => onExplanation(event.currentTarget.value)}
      />
      {error && <Text className={classes.error} role="alert">{error}</Text>}
      <Group className={classes.dialogActions}>
        <Button variant="default" size="sm" disabled={sending} onClick={onRecount}>{t('difference.recount')}</Button>
        <Button size="sm" loading={sending} onClick={() => { setChecked(true); if (!problem) onConfirm(); }}>{t('difference.confirm')}</Button>
      </Group>
    </Stack>
  );
}
