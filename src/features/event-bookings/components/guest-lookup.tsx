'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, Anchor, Button, Container, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { confirmAccess, guestBookingActions, requestCode } from '../api/public-bookings.api';
import { guestBookingKey } from '../api/booking-queries';
import type { Access, Challenge } from '../schemas/booking.schema';
import { BookingResults } from './booking-results';
import { useGuestAccess } from './guest-access';
import { useDeadline } from '@/shared/hooks/use-deadline';
import { VerificationCode } from './verification-code';
import { BookingFacts } from './booking-facts';
import classes from './event-bookings.module.css';

function VerifyEmail({ onAccess }: { onAccess: (access: Access & { email: string }) => void }) {
  const { t } = useTranslation('bookings');
  const [email, setEmail] = useState('');
  const [proof, setProof] = useState<Challenge | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const ready = useDeadline(cooldown);
  const mutation = useMutation({
    retry: false, gcTime: 0, networkMode: 'always',
    mutationFn: async (code?: string): Promise<Challenge | Access> => code && proof
      ? confirmAccess(email.trim(), proof.challenge, code)
      : requestCode({ action: 'MANAGE', email: email.trim() }),
  });
  function submit(code?: string) {
    if (mutation.isPending) return;
    mutation.mutate(code, {
      onSuccess: result => {
        mutation.reset();
        if ('accessToken' in result) onAccess({ ...result, email: email.trim().toLowerCase() });
        else { setProof(result); setCooldown(Date.now() + 60_000); }
      },
      onError: error => { if (error instanceof ApiError && error.code === 'RATE_LIMITED') setCooldown(Date.now() + 60_000); },
    });
  }
  return <Stack>
    {mutation.isError && <Alert role="alert" color="warning">{t(['errors.' + (mutation.error instanceof ApiError ? mutation.error.code : 'generic'), 'errors.generic'])}</Alert>}
    {proof ? <>
      <BookingFacts facts={[{ label: t('email'), value: email }]} />
      <VerificationCode key={proof.challenge} proof={proof} busy={mutation.isPending} cooldown={cooldown}
        verify={submit} resend={() => submit()} edit={() => { setProof(null); mutation.reset(); }} />
    </> : <form onSubmit={event => { event.preventDefault(); if (ready) submit(); }}><Stack>
      <TextInput label={t('email')} value={email} required maxLength={100} type="email" autoComplete="email" disabled={mutation.isPending}
        onChange={event => setEmail(event.currentTarget.value)} />
      <Button type="submit" className={classes.primaryAction} loading={mutation.isPending} disabled={!ready}>{t('requestCode')}</Button>
      {!ready && <Text>{t('cooldown')}</Text>}
    </Stack></form>}
  </Stack>;
}
export function GuestLookup() {
  const { t } = useTranslation('bookings');
  const access = useGuestAccess();
  const grant = access.grant;
  const api = grant && guestBookingActions(grant.accessToken);
  return <Container size="sm" py="xl"><Stack>
    <Anchor component={Link} href="/events">{t('events')}</Anchor>
    <Title>{t('lookup')}</Title>
    {access.expired && <Alert role="status">{t('errors.BOOKING_ACCESS_REQUIRED')}</Alert>}
    {grant && api ? <>
      <Group justify="flex-end"><Button variant="subtle" onClick={() => access.replace(null)}>{t('changeEmail')}</Button></Group>
      <BookingResults key={grant.scope} scope={[...guestBookingKey, grant.scope]}
        list={(page, size, signal) => access.run(grant, () => api.list(page, size, signal))}
        cancel={code => access.run(grant, () => api.cancel(code))} resend={code => access.run(grant, () => api.resend(code))} />
    </> : <VerifyEmail onAccess={access.replace} />}
  </Stack></Container>;
}
