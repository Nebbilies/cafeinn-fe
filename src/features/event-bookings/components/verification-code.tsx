import { useEffect, useState } from 'react';
import { Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { Challenge } from '../schemas/booking.schema';
import classes from './event-bookings.module.css';

export function useDeadline(at: number) {
  const [observed, setObserved] = useState(() => Date.now());
  useEffect(() => {
    const timer = setTimeout(() => setObserved(Date.now()), Math.max(0, at - Date.now()));
    return () => clearTimeout(timer);
  }, [at]);
  return at <= observed;
}
export function VerificationCode({ proof, cooldown, busy, verify, resend, edit }: {
  proof: Challenge; cooldown: number; busy: boolean; verify: (code: string) => void; resend: () => void; edit: () => void;
}) {
  const { t } = useTranslation('bookings');
  const [code, setCode] = useState('');
  const expired = useDeadline(Date.parse(proof.expiresAt));
  const canResend = useDeadline(cooldown);
  return <form onSubmit={event => { event.preventDefault(); if (!expired && !busy && /^\d{6}$/.test(code)) verify(code); }}>
    <Stack>
      <Text>{t(expired ? 'expired' : 'codeSent')}</Text>
      <TextInput label={t('code')} value={code} autoComplete="one-time-code" inputMode="numeric" maxLength={6}
        onChange={event => setCode(event.currentTarget.value)} disabled={busy || expired} />
      <Group><Button type="submit" className={classes.primaryAction} loading={busy} disabled={expired || !/^\d{6}$/.test(code)}>{t('verify')}</Button>
        <Button variant="light" disabled={busy || !canResend} onClick={resend}>{t('newCode')}</Button>
        <Button variant="subtle" disabled={busy} onClick={edit}>{t('edit')}</Button></Group>
      {!canResend && <Text size="sm" c="dimmed">{t('cooldown')}</Text>}
    </Stack>
  </form>;
}
