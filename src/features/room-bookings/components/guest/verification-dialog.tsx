'use client';

import { useState, type FormEvent } from 'react';
import { Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { verificationCodeSchema } from '../../schemas/room-booking.schema';

type VerificationDialogProps = {
  opened: boolean;
  title: string;
  maskedEmail: string;
  verifying: boolean;
  resending: boolean;
  /** Translated error of the last attempt (wrong, expired or exhausted code). */
  error: string | null;
  /** Translated confirmation after "Gửi lại mã". */
  notice: string | null;
  onBack: () => void;
  onResend: () => void;
  onVerify: (code: string) => void;
};

/** KH05 "Xác thực email" (booking and lookup): six-digit code, back, resend, verify. */
export function VerificationDialog({ opened, title, maskedEmail, verifying, resending, error, notice, onBack, onResend, onVerify }: VerificationDialogProps) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [formatError, setFormatError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = verificationCodeSchema.safeParse(code);
    if (!result.success) {
      setFormatError(result.error.issues[0]?.message ?? 'roomBookings.errors.codeFormat');
      return;
    }
    setFormatError(null);
    onVerify(result.data);
  };

  return (
    <Modal opened={opened} onClose={onBack} size={440} centered title={title} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <Text size="sm" c="dimmed">{t('roomBookings.verify.sentTo', { email: maskedEmail })}</Text>
          <Text fz="lg" fw={600}>{t('roomBookings.verify.heading')}</Text>
          <TextInput
            size="md"
            label={t('roomBookings.verify.code')}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            error={formatError ? t(formatError) : undefined}
            onChange={(event) => { setCode(event.currentTarget.value.replace(/\D/g, '')); setFormatError(null); }}
            data-autofocus
          />
          {error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{error}</Text>}
          {notice && !error && <Text size="sm" c="dimmed" role="status">{notice}</Text>}
          <Group gap="sm">
            <Button variant="default" size="md" onClick={onBack}>{t('roomBookings.verify.back')}</Button>
            <Button variant="default" size="md" loading={resending} disabled={verifying} onClick={() => { setCode(''); onResend(); }}>{t('roomBookings.verify.resend')}</Button>
            <Button type="submit" size="md" loading={verifying} disabled={resending}>{t('roomBookings.verify.submit')}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
