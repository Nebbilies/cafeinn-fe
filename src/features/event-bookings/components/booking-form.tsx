import Link from 'next/link';
import { Alert, Anchor, Button, Checkbox, Divider, Group, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { ambiguousWrite, refreshBookings, termsOptions } from '../api/booking-queries';
import { beginAttempt, finishAttempt } from '../api/pending-attempt';
import { usePendingAttempt } from '../hooks/use-pending-attempt';
import { createOnline, requestCode } from '../api/public-bookings.api';
import { onlineIntent, staffIntent, type Access, type Challenge, type OnlineIntent, type Receipt, type StaffIntent } from '../schemas/booking.schema';
import { BookingSummary } from './booking-summary';
import { BookingEventTime, BookingFacts } from './booking-facts';
import classes from './event-bookings.module.css';
import { useDeadline } from '@/shared/hooks/use-deadline';
import { VerificationCode } from './verification-code';

type Mode = { staff: true; create: (input: StaffIntent) => Promise<Receipt>; lookupPhone: (phone: string) => void } | {
  staff: false; useEmail: (email: string) => void; grant: (access: Access & { email: string }) => void;
};
type Proof = Challenge & { intent: OnlineIntent };
type CreationResult = { receipt: Receipt; access?: Access };
type ConfirmedCreation = CreationResult & { reference: string };
type Result = { proof: Proof } | ConfirmedCreation;

export function BookingForm({ programId, available, visible, mode, onDone, attemptKey }: {
  attemptKey: string; programId: number; available: boolean; visible: boolean; mode: Mode; onDone?: () => void;
}) {
  const { t, i18n } = useTranslation('bookings');
  const money = useFormatMoney();
  const client = useQueryClient();
  const offer = useQuery({ ...termsOptions(programId), enabled: available });
  const terms = offer.data;
  const [input, setInput] = useState({ contactName: '', email: '', phone: '', guestCount: '1', notes: '' });
  const [consent, setConsent] = useState<string | null>(null);
  const [proof, setProof] = useState<Proof | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedCreation | null>(null);
  const [errorCode, setErrorCode] = useState('');
  const pending = usePendingAttempt(attemptKey);
  const [reviewedAttempt, setReviewedAttempt] = useState<string | null>(null);
  // The attempt stays recoverable if this form leaves the screen before rendering the receipt.
  useEffect(() => {
    if (visible && confirmed) finishAttempt(attemptKey, confirmed.reference);
  }, [attemptKey, confirmed, visible]);

  async function create(request: () => Promise<CreationResult>) {
    const reference = crypto.randomUUID();
    beginAttempt(attemptKey, reference);
    let result: CreationResult;
    try { result = await request(); }
    catch (error) {
      if (ambiguousWrite(error)) throw new ApiError(0, 'CREATE_UNKNOWN');
      finishAttempt(attemptKey, reference);
      throw error;
    }
    refreshBookings(client);
    return { ...result, reference };
  }
  const [cooldown, setCooldown] = useState(0);
  const canRequest = useDeadline(cooldown);
  const mutation = useMutation({
    retry: false, gcTime: 0, networkMode: 'always',
    mutationFn: async (code?: string): Promise<Result> => {
      // Read the current offer before every confirmation, including after OTP entry.
      const current = await client.fetchQuery(termsOptions(programId));
      if (current.termsToken !== consent || (proof && proof.intent.termsToken !== consent))
        throw new ApiError(409, 'EVENT_BOOKING_TERMS_CHANGED');
      const fields = { ...input, email: input.email || undefined, guestCount: Number(input.guestCount), termsToken: current.termsToken };
      if (mode.staff) {
        const checked = staffIntent.safeParse({ ...fields, guestConfirmed: true });
        if (!checked.success) throw new ApiError(400, 'INVALID_INPUT');
        return create(async () => ({ receipt: await mode.create(checked.data) }));
      }
      const checked = onlineIntent.safeParse(fields);
      if (!checked.success) throw new ApiError(400, 'INVALID_INPUT');
      if (!code) {
        const intent = proof?.intent ?? checked.data;
        mode.useEmail(intent.email);
        const next = await requestCode({ action: 'CREATE', programId, booking: intent });
        return { proof: { ...next, intent } };
      }
      if (!proof || Date.parse(proof.expiresAt) <= Date.now()) throw new ApiError(400, 'INVALID_BOOKING_CODE');
      return create(async () => {
        const { booking, deliveryStatus, accessToken, expiresAt } = await createOnline(programId, proof.intent, proof.challenge, code);
        return { receipt: { booking, deliveryStatus }, access: { accessToken, expiresAt } };
      });
    },
  });
  function submit(code?: string) {
    if (mutation.isPending || pending || !available) return;
    setErrorCode('');
    mutation.mutate(code, {
      onSuccess: result => {
        mutation.reset();
        if ('proof' in result) { setProof(result.proof); setCooldown(Date.now() + 60_000); return; }
        setConfirmed(result);
        setProof(null);
        if (!mode.staff && result.access) mode.grant({ ...result.access, email: input.email.trim().toLowerCase() });
      },
      onError: error => {
        const key = error instanceof ApiError ? error.code : 'generic';
        setErrorCode(key);
        if (key === 'CREATE_UNKNOWN' && mode.staff) mode.lookupPhone(input.phone.trim());
        if (key === 'STAFF_SESSION_CHECK' || key === 'STAFF_SESSION_CHANGED') setConsent(null);
        if (key === 'RATE_LIMITED') setCooldown(Date.now() + 60_000);
        if (key === 'EVENT_BOOKING_TERMS_CHANGED') { setProof(null); setConsent(null); void offer.refetch(); }
        if (['EVENT_CAPACITY_EXCEEDED', 'EVENT_REGISTRATION_CLOSED', 'EVENT_BOOKING_EVENT_NOT_FOUND'].includes(key)) refreshBookings(client);
      },
    });
  }
  const renderError = (code: string) => t(['errors.' + code, 'errors.generic']);
  const lookup = !mode.staff && <Anchor component={Link} href="/booking-lookup" underline="always">{t('lookup')}</Anchor>;
  if (confirmed) return <Stack><Title order={3}>{t('created')}</Title><BookingSummary {...confirmed.receipt} withBorder={false} />{lookup}
    {onDone && <Button variant="light" onClick={onDone}>{t('done')}</Button>}</Stack>;
  if (pending && !mutation.isPending) return <Stack>
    <Alert color="warning" role="alert" icon={<CafeIcon name="info" />}>{t(mode.staff ? 'unknownStaff' : 'unknownGuest')}</Alert>
    {input.contactName && <BookingFacts facts={[
      { label: t('contactName'), value: input.contactName },
      ...(input.phone ? [{ label: t('phone'), value: input.phone }] : []),
      ...(input.email ? [{ label: t('EMAIL'), value: input.email }] : []),
      { label: t('guestCount'), value: input.guestCount },
      ...(input.notes ? [{ label: t('notes'), value: input.notes }] : []),
    ]} />}
    {lookup}
    <Text>{t('delayedBooking')}</Text>
    <Checkbox label={t('reviewedLookup')} checked={reviewedAttempt === pending}
      onChange={event => setReviewedAttempt(event.currentTarget.checked ? pending : null)} />
    <Button variant="light" disabled={reviewedAttempt !== pending} onClick={() => {
      finishAttempt(attemptKey, pending);
      setReviewedAttempt(null); setConsent(null); setProof(null); setErrorCode('');
      onDone?.();
    }}>{t('finishReview')}</Button>
  </Stack>;
  if (!available && !mutation.isPending) return <Alert role="status">{t('offerUnavailable')}</Alert>;
  const busy = mutation.isPending;
  const verifying = proof && consent === terms?.termsToken;
  const deadline = (value: string) => <time dateTime={value}>{formatEventTime(value, i18n.language)}</time>;
  return <Stack>
    {offer.isPending && <Text role="status">{t('loading')}</Text>}
    {offer.isError && <Alert role="alert" color="error">{renderError(offer.error instanceof ApiError ? offer.error.code : 'generic')}
      <Button variant="subtle" onClick={() => void offer.refetch()}>{t('retry')}</Button></Alert>}
    {terms && !verifying && <Stack gap="sm">
      <Title order={3}>{terms.name}</Title>
      <BookingEventTime {...terms} />
      <BookingFacts facts={[
        { label: t('price'), value: <Text span fw={600}>{t('priceAtCafe', { amount: money(terms.surchargePerPerson) })}</Text> },
        { label: t('registerBy'), value: deadline(terms.registrationDeadline), icon: 'clock' },
        { label: t('hold'), value: deadline(terms.holdUntil) },
        { label: t('cancelBy'), value: deadline(terms.cancellationDeadline) },
      ]} />
      <Divider />
    </Stack>}
    {errorCode && <Alert role="alert" color="warning">{renderError(errorCode)}</Alert>}
    {errorCode === 'EVENT_BOOKING_DUPLICATE' && lookup}
    {verifying ? <>
      <BookingFacts facts={[
        { label: t('email'), value: proof.intent.email },
        { label: t('guestCount'), value: proof.intent.guestCount },
      ]} />
      <VerificationCode key={proof.challenge} proof={proof} cooldown={cooldown} busy={busy || offer.isError} verify={submit}
        resend={() => submit()} edit={() => { setProof(null); setConsent(null); setErrorCode(''); }} />
    </> : terms && <form onSubmit={event => { event.preventDefault(); if (consent === terms.termsToken && !offer.isError) submit(); }}>
      <Stack>
        <div className={classes.formFields}>
          {(['contactName', 'phone', 'email', 'guestCount'] as const).map(key => <TextInput key={key}
          label={t(key)} type={{ phone: 'tel', email: 'email', contactName: 'text', guestCount: 'number' }[key]}
          autoComplete={{ phone: 'tel', email: 'email', contactName: 'name', guestCount: 'off' }[key]}
          maxLength={{ phone: 32, email: 100, contactName: 100, guestCount: 5 }[key]}
          minLength={key === 'phone' ? 7 : undefined} min={key === 'guestCount' ? 1 : undefined} max={key === 'guestCount' ? 65535 : undefined}
          required={key !== 'email' || !mode.staff} value={input[key]} disabled={busy}
          onChange={event => { setProof(null); setInput({ ...input, [key]: event.currentTarget.value }); }} />)}
        </div>
        <Textarea label={t('notes')} description={t('notesHint')} value={input.notes} maxLength={255} disabled={busy}
          onChange={event => { setProof(null); setInput({ ...input, notes: event.currentTarget.value }); }} />
        <Checkbox label={t(mode.staff ? 'staffConsent' : 'consent')} checked={consent === terms.termsToken} disabled={busy}
          onChange={event => { setProof(null); setConsent(event.currentTarget.checked ? terms.termsToken : null); }} />
        <Group><Button className={classes.primaryAction} type="submit" loading={busy} disabled={offer.isError || consent !== terms.termsToken || (!mode.staff && !canRequest)}>
          {t(mode.staff ? 'create' : 'requestCode')}</Button></Group>
        {!mode.staff && !canRequest && <Text size="sm">{t('cooldown')}</Text>}
      </Stack>
    </form>}
  </Stack>;
}
