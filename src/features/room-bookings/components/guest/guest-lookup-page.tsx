'use client';

import { useCallback, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button, Paper, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import { apiErrorCode, roomBookingErrorKey } from '../../api/room-bookings.queries';
import { useNow } from '../../hooks/use-now';
import { useCancelGuestBooking, useExchangeManagementToken, useLookupBookings, useRequestBookingChallenge } from '../../hooks/use-room-booking-mutations';
import { lookupEmailSchema, type BookingLookup, type EmailChallenge, type GuestBooking } from '../../schemas/room-booking.schema';
import { CancelBookingDialog } from '../cancel-booking-dialog';
import { BookingCard } from './booking-card';
import { guestRoomsPath } from './guest-rooms-page';
import { VerificationDialog } from './verification-dialog';
import classes from '../room-booking.module.css';

type Challenge = EmailChallenge & { issuedAt: number };

/**
 * KH06 "Tra cứu lượt đặt": verify the booking email (KH05), exchange the code for a management token kept in
 * memory for its 15 minutes (K4), list the room bookings for it and cancel a held one before the deadline (K5).
 */
export function GuestLookupPage() {
  const { t } = useTranslation();
  const requestCode = useRequestBookingChallenge();
  const exchange = useExchangeManagementToken();
  const lookup = useLookupBookings();
  const cancel = useCancelGuestBooking();
  const singleFlight = useSingleFlight();
  const now = useNow();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  // The challenge and the token live in component state only: never in storage or the URL (K1, K4).
  const [verification, setVerification] = useState<Challenge | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resent, setResent] = useState(false);
  const [access, setAccess] = useState<string | null>(null);
  const [found, setFound] = useState<BookingLookup | null>(null);
  const [cancelling, setCancelling] = useState<GuestBooking | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const sendCode = (onSent: (sent: Challenge) => void) =>
    requestCode.mutate({ email: email.trim() }, { onSuccess: (sent) => onSent({ ...sent, issuedAt: Date.now() }) });

  const submitEmail = (event: FormEvent) => {
    event.preventDefault();
    const parsed = lookupEmailSchema.safeParse(email);
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? 'roomBookings.errors.emailInvalid');
      return;
    }
    setEmailError(null);
    setPageError(null);
    exchange.reset();
    sendCode((sent) => { setVerification(sent); setResent(false); setVerifying(true); });
  };

  const verify = (code: string) => {
    if (!verification) return;
    void singleFlight(() => exchange.mutateAsync({ email: email.trim(), challenge: verification.challenge, code })
      .then(({ accessToken }) => {
        setAccess(accessToken);
        setVerifying(false);
        setVerification(null);
        return loadBookings(accessToken);
      })
      .catch(() => undefined));
  };

  const restart = (errorKey: string | null) => {
    setFound(null);
    setAccess(null);
    setCancelling(null);
    setVerification(null);
    setVerifying(false);
    requestCode.reset();
    cancel.reset();
    exchange.reset();
    lookup.reset();
    setPageError(errorKey);
  };

  const loadBookings = (accessToken: string) => lookup.mutateAsync({ accessToken }).then(
    setFound,
    (error) => {
      if (apiErrorCode(error) === 'BOOKING_ACCESS_REQUIRED') restart(roomBookingErrorKey(error));
    },
  );
  const retryLookup = () => {
    if (access) void singleFlight(() => loadBookings(access));
  };

  const confirmCancel = () => {
    if (!cancelling || !access) return undefined;
    return cancel.mutateAsync({ bookingCode: cancelling.bookingCode, accessToken: access }).then(
      (updated) => {
        setFound((current) => current && { ...current, bookings: current.bookings.map((item) => (item.bookingCode === updated.bookingCode ? updated : item)) });
        setCancelling(null);
        cancel.reset();
        setToast({ id: Date.now(), text: t('roomBookings.cancelledToast', { code: updated.bookingCode }) });
      },
      (error) => {
        const code = apiErrorCode(error);
        // K4: an expired token asks for a new code; K5: the server decides, and a refusal refreshes the list.
        if (code === 'BOOKING_ACCESS_REQUIRED') restart(roomBookingErrorKey(error));
        else if (code === 'BOOKING_NOT_CANCELLABLE' || code === 'BOOKING_NOT_FOUND') {
          setCancelling(null);
          cancel.reset();
          setToast({ id: Date.now(), text: t(roomBookingErrorKey(error)) });
          return loadBookings(access);
        }
      },
    );
  };

  const verifyError = exchange.error ? t(roomBookingErrorKey(exchange.error))
    : requestCode.error && verifying ? t(roomBookingErrorKey(requestCode.error)) : null;

  return (
    <div className={classes.page}>
      <Text component="h1" className={classes.pageTitle}>{t('roomBookings.lookup.title')}</Text>
      {access && <Text size="sm" c="dimmed">{t('roomBookings.lookup.resultFor', { email: email.trim() })}</Text>}
      {access && lookup.isPending && <Text size="sm" role="status">{t('roomBookings.lookup.loading')}</Text>}
      {access && lookup.error && (
        <Stack gap="xs" align="flex-start">
          <Text size="sm" c="var(--cafe-status-error)" role="alert">
            {t(apiErrorCode(lookup.error) === 'RATE_LIMITED' ? roomBookingErrorKey(lookup.error) : 'roomBookings.lookup.loadError')}
          </Text>
          <Button variant="default" onClick={retryLookup}>{t('roomBookings.grid.retry')}</Button>
        </Stack>
      )}
      {!access ? (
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
      ) : found && (
        <>
          {found.bookings.length === 0 ? (
            <div className={classes.stateBox}>
              <Text size="sm">{t('roomBookings.lookup.empty')}</Text>
              <Button component={Link} href={guestRoomsPath} size="md">{t('roomBookings.guest.backToRooms')}</Button>
            </div>
          ) : found.bookings.map((booking) => (
            <BookingCard key={booking.bookingCode} booking={booking}>
              {booking.status === 'HELD' && Date.parse(booking.cancellationDeadlineAt) > now.getTime() ? (
                <Button variant="default" size="sm" w={240} maw="100%" disabled={lookup.isPending} onClick={() => { cancel.reset(); setCancelling(booking); }}>{t('roomBookings.cancel.action')}</Button>
              ) : booking.status === 'HELD' ? (
                <Text size="sm" c="dimmed">{t('roomBookings.lookup.cancelClosed')}</Text>
              ) : null}
            </BookingCard>
          ))}
        </>
      )}
      {access && <Button variant="default" size="md" w="fit-content" disabled={lookup.isPending} onClick={() => restart(null)}>{t('roomBookings.lookup.another')}</Button>}

      {verification && (
        <VerificationDialog
          key={verification.challenge}
          opened={verifying}
          title={t('roomBookings.verify.lookupTitle')}
          email={email.trim()}
          conditions={verification.conditions}
          resendAvailableAt={verification.issuedAt + 60_000}
          verifying={exchange.isPending}
          resending={requestCode.isPending}
          error={verifyError}
          notice={resent ? t('roomBookings.verify.resent') : null}
          onBack={() => { exchange.reset(); lookup.reset(); setVerifying(false); }}
          onResend={() => { exchange.reset(); lookup.reset(); sendCode((sent) => { setVerification(sent); setResent(true); }); }}
          onVerify={verify}
        />
      )}
      <CancelBookingDialog
        bookingCode={cancelling?.bookingCode ?? null}
        submitting={cancel.isPending}
        error={cancel.error ? t(roomBookingErrorKey(cancel.error)) : null}
        onClose={() => setCancelling(null)}
        onConfirm={confirmCancel}
      />
      <FeedbackToast message={toast} onClose={closeToast} />
    </div>
  );
}
