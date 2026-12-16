'use client';

import { TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { amountInvalid, formattedAmount, pastedAmount, typedAmount, type AmountField } from '../shift-view';

/** Format on blur so an incomplete thousands group remains visible while editing. */
export function AmountInput({ label, value, disabled, required, onChange }: {
  label: string; value: AmountField; disabled: boolean; required?: boolean; onChange: (value: AmountField) => void;
}) {
  const { t, i18n } = useTranslation('shifts');
  return (
    <TextInput
      label={label}
      inputMode="numeric"
      autoComplete="off"
      value={value.text}
      disabled={disabled}
      required={required}
      error={amountInvalid(value) ? t('amount.invalid') : undefined}
      onPaste={(event) => {
        event.preventDefault();
        const { value: text, selectionStart, selectionEnd } = event.currentTarget;
        onChange(pastedAmount(text, event.clipboardData.getData('text/plain'), selectionStart ?? 0, selectionEnd ?? text.length, i18n.language));
      }}
      onChange={(event) => onChange(typedAmount(event.currentTarget.value))}
      onBlur={() => {
        const formatted = formattedAmount(value, i18n.language);
        if (formatted.text !== value.text) onChange(formatted);
      }}
    />
  );
}
