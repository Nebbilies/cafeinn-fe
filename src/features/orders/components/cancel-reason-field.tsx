'use client';

import { Button, Group, Stack, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { cancelQuickReasons, maxCancelReasonLength } from '../pos-view';

/**
 * The mandatory cancellation reason (X2). A quick reason fills the field and stays editable; the
 * error shows once the user tried to confirm.
 */
export function CancelReasonField({ value, onChange, errorKey, disabled }: {
  value: string; onChange: (value: string) => void; errorKey: string | null; disabled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Stack gap="xs">
      <Group gap="xs" role="group" aria-label={t('orders.cancel.quickReasons.label')}>
        {cancelQuickReasons.map((reason) => (
          <Button key={reason} size="xs" variant="default" disabled={disabled} onClick={() => onChange(t(`orders.cancel.quickReasons.${reason}`))}>
            {t(`orders.cancel.quickReasons.${reason}`)}
          </Button>
        ))}
      </Group>
      <Textarea
        label={t('orders.cancel.reason.label')}
        withAsterisk
        autosize
        minRows={2}
        maxLength={maxCancelReasonLength + 1}
        value={value}
        disabled={disabled}
        error={errorKey ? t(errorKey) : undefined}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </Stack>
  );
}
