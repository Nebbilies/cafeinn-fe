'use client';

import { useCallback, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button, Paper, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { apiErrorCode, remainingAttempts, roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useCancelGuestBooking, useLookupBookings, useRequestEmailVerification } from '../../hooks/use-room-booking-mutations';
import { lookupEmailSchema, type BookingLookup, type EmailVerification, type GuestBooking } from '../../schemas/room-booking.schema';
import { CancelBookingDialog } from '../cancel-booking-dialog';
import { BookingCard } from './booking-card';
import { guestRoomsPath } from './guest-rooms-page';
import { VerificationDialog } from './verification-dialog';
import classes from '../room-booking.module.css';

/**
 * KH06 "Tra cứu lượt đặt": verify the booking email (KH05), list the room bookings for it and
 * cancel a held one before the deadline with the short-lived lookup token.
 */
export function GuestLookupPage() {
  const { t } = useTranslation();
  const requestCode = useRequestEmailVerification();
  const lookup = useLookupBookings();
  const cancel = useCancelGuestBooking();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [verification, setVerification] = useState<EmailVerification | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resent, setResent] = useState(false);
  const [found, setFound] = useState<BookingLookup | null>(null);
  const [cancelling, setCancelling] = useState<GuestBooking | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const sendCode = (onSent: (sent: EmailVerification) => void) =>
    requestCode.mutate({ email: email.trim(), purpose: 'BOOKING_LOOKUP' }, { onSuccess: onSent });

  const submitEmail = (event: FormEvent) => {
    event.preventDefault();
    const parsed = lookupEmailSchema.safeParse(email);
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? 'roomBookings.errors.emailInvalid');
      return;
    }
    setEmailError(null);
    setPageError(null);
    lookup.reset();
    sendCode((sent) => { setVerification(sent); setResent(false); setVerifying(true); });
  };

  const verify = (code: string) => lookup.mutate({ email: email.trim(), verificationCode: code }, {
    onSuccess: (result) => { setFound(result); setVerifying(false); },
  });

  const restart = (errorKey: string | null) => {
    setFound(null);
    setCancelling(null);
    setVerification(null);
    cancel.reset();
    lookup.reset();
    setPageError(errorKey);
  };

  const confirmCancel = () => {
    if (!cancelling || !found) return undefined;
    return cancel.mutateAsync({ bookingId: cancelling.id, token: found.token }).then(
      (updated) => {
        setFound((current) => current && { ...current, bookings: current.bookings.map((item) => (item.id === updated.id ? updated : item)) });
        setCancelling(null);
        cancel.reset();
        setToast({ id: Date.now(), text: t('roomBookings.cancelledToast', { code: updated.code }) });
      },
      (error) => {
        if (apiErrorCode(error) === 'LOOKUP_EXPIRED') restart(roomBookingErrorKey(error));
      },
    );
  };

  const attempts = remainingAttempts(lookup.error);
  const verifyError = lookup.error
    ? [t(roomBookingErrorKey(lookup.error)), attempts !== null ? t('roomBookings.apiErrors.remainingAttempts', { count: attempts }) : ''].filter(Boolean).join(' ')
    : requestCode.error && verifying ? t(roomBookingErrorKey(requestCode.error)) : null;

  return (
    <div className={classes.page}>
      <Text component="h1" className={classes.pageTitle}>{t('roomBookings.lookup.title')}</Text>
      {!found ? (
        <>
          <Text size="sm" c="dimmed">{t('roomBookings.lookup.description')}</Text>
          {pageError && <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(pageError)}</Text>}
          <Paper withBorder radius="md" className={classes.card}>
            <form onSubmit={submitEmail} noValidate>
              <Stack gap="md">
                <Text component="h2" fz="lg" fw={600}>{t('roomBookings.lookup.emailHeading')}</Text>
                <TextInput
                  size="md"
                  type="email"
                  label={t('roomBookings.form.email')}
                  autoComplete="email"
                  maxLength={100}
                  value={email}
                  error={emailError ? t(emailError) : undefined}
                  onChange={(event) => { setEmail(event.currentTarget.value); setEmailError(null); }}
                />
                {requestCode.error && !verifying && <Text size="sm" c="var(--cafe-status-error)" role="alert">{t(roomBookingErrorKey(requestCode.error))}</Text>}
                <Button type="submit" size="md" fullWidth loading={requestCode.isPending && !verifying}>{t('roomBookings.lookup.sendCode')}</Button>
              </Stack>
            </form>
          </Paper>
        </>
      ) : (
        <>
          <Text size="sm" c="dimmed">{t('roomBookings.lookup.resultFor', { email: email.trim() })}</Text>
          {found.bookings.length === 0 ? (
            <div className={classes.stateBox}>
              <Text size="sm">{t('roomBookings.lookup.empty')}</Text>
              <Button component={Link} href={guestRoomsPath} size="md">{t('roomBookings.guest.backToRooms')}</Button>
            </div>
          ) : found.bookings.map((booking) => (
            <BookingCard key={booking.id} booking={booking}>
              {booking.allowedActions.includes('CANCEL') ? (
                <Button variant="default" size="sm" w={240} maw="100%" onClick={() => { cancel.reset(); setCancelling(booking); }}>{t('roomBookings.cancel.action')}</Button>
              ) : booking.status === 'HELD' ? (
                <Text size="sm" c="dimmed">{t('roomBookings.lookup.cancelClosed')}</Text>
              ) : null}
            </BookingCard>
          ))}
          <Button variant="default" size="md" onClick={() => restart(null)}>{t('roomBookings.lookup.another')}</Button>
        </>
      )}

      {verification && (
        <VerificationDialog
          key={verification.expiresAt}
          opened={verifying}
          title={t('roomBookings.verify.lookupTitle')}
          maskedEmail={verification.maskedEmail}
          verifying={lookup.isPending}
          resending={requestCode.isPending}
          error={verifyError}
          notice={resent ? t('roomBookings.verify.resent') : null}
          onBack={() => { lookup.reset(); setVerifying(false); }}
          onResend={() => { lookup.reset(); sendCode((sent) => { setVerification(sent); setResent(true); }); }}
          onVerify={verify}
        />
      )}
      <CancelBookingDialog
        bookingCode={cancelling?.code ?? null}
        submitting={cancel.isPending}
        error={cancel.error ? t(roomBookingErrorKey(cancel.error)) : null}
        onClose={() => setCancelling(null)}
        onConfirm={confirmCancel}
      />
      <FeedbackToast message={toast} onClose={closeToast} />
    </div>
  );
}
