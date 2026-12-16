'use client';

import { TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { amountInvalid, pastedAmount, typedAmount, type AmountField } from '../shift-view';

/** A whole-dong amount with thousands separators while typing, like the cash field of BH05. */
export function AmountInput({ label, value, disabled, onChange }: {
  label: string; value: AmountField; disabled: boolean; onChange: (value: AmountField) => void;
}) {
  const { t, i18n } = useTranslation('shifts');
  return (
    <TextInput
      label={label}
      inputMode="numeric"
      autoComplete="off"
      value={value.text}
      disabled={disabled}
      error={amountInvalid(value) ? t('amount.invalid') : undefined}
      onPaste={(event) => {
        event.preventDefault();
        const { value: text, selectionStart, selectionEnd } = event.currentTarget;
        onChange(pastedAmount(text, event.clipboardData.getData('text/plain'), selectionStart ?? 0, selectionEnd ?? text.length, i18n.language));
      }}
      onChange={(event) => onChange(typedAmount(event.currentTarget.value, i18n.language))}
    />
  );
}
