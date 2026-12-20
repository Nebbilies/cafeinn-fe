'use client';

import { Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { maxRefundTextLength } from '../refund-view';

/** The mandatory reason (F1) or basis (F7): 1–255 characters; the error shows once the user tried to send. */
export function RefundTextField({ label, value, onChange, errorKey, disabled }: {
  label: string; value: string; onChange: (value: string) => void; errorKey: string | null; disabled: boolean;
}) {
  const { t } = useTranslation('refunds');
  return (
    <Textarea
      label={label}
      withAsterisk
      autosize
      minRows={2}
      maxLength={maxRefundTextLength + 1}
      value={value}
      disabled={disabled}
      error={errorKey ? t(errorKey) : undefined}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}
