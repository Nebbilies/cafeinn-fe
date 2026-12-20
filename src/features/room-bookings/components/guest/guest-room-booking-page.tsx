'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Loader, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { useSingleFlight } from '@/shared/hooks/use-single-flight';
import { apiErrorCode, roomBookingErrorKey, slotErrorCodes } from '../../api/room-bookings.queries';
import { useNow } from '../../hooks/use-now';
import { useRoomSlot } from '../../hooks/use-room-availability';
import { parsePositiveId } from '@/shared/utils/url-id';
import { useCreateOnlineBooking, useRequestBookingChallenge } from '../../hooks/use-room-booking-mutations';
import { isLocalDate, isRequestableWindow, validateRequestedSlot, vietnamDate } from '../../room-schedule';
import type { BookingContactValues, EmailChallenge, OnlineBookingResult } from '../../schemas/room-booking.schema';
import { BookingContactForm, type BookingContact } from '../booking-contact-form';
import { BookingSlotSummary, type BookingSlot } from '../booking-slot-summary';
import { BookingCard } from './booking-card';
import { contactDraft, saveContactDraft } from './contact-draft';
import { guestLookupPath, parseGuests, roomsHref } from './guest-rooms-page';
import { VerificationDialog } from './verification-dialog';
import classes from '../room-booking.module.css';

type Step = 'review' | 'contact' | 'verify';

/**
 * KH08 room page for the slot in the URL, KH09 contact dialog and KH05 email verification.
 * The booking is created only after the code is verified; a lost slot sends the guest back to KH07.
 */
export function GuestRoomBookingPage({ roomId }: { roomId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  const now = useNow();
  const dateParam = params.get('date');
  const date = isLocalDate(dateParam) ? dateParam : vietnamDate(now);
  const guests = parseGuests(params.get('guests'));
  const startTime = params.get('start') ?? '';
  const endTime = params.get('end') ?? '';
  // V4: with a well-formed future range the calendar also returns every room's estimate; a malformed or past
  // range is reported by the local check below instead of being sent.
  const requestedWindow = isRequestableWindow(date, startTime, endTime, now) ? { startTime, endTime } : null;
  const selectedRoomId = parsePositiveId(roomId);
  const availability = useRoomSlot({ audience: 'guest', date, guestCount: guests, roomId: selectedRoomId ?? 0, window: requestedWindow });
  // The server also rejects a range off the half-hour grid or outside opening hours: show the invalid-link state.
  const rejectedRange = requestedWindow !== null && apiErrorCode(availability.error) === 'INVALID_INPUT';
  const requestCode = useRequestBookingChallenge();
  const singleFlight = useSingleFlight();
  const createBooking = useCreateOnlineBooking();
  const [step, setStep] = useState<Step>('review');
  const [contact, setContact] = useState<BookingContact | null>(null);
  const [formValues, setFormValues] = useState<BookingContactValues | null>(null);
  // K1: the challenge lives in component state only, never in storage or the URL.
  const [verification, setVerification] = useState<(EmailChallenge & { email: string; issuedAt: number }) | null>(null);
  const [resent, setResent] = useState(false);
  const [result, setResult] = useState<OnlineBookingResult | null>(null);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = () => setToast(null);
  const backHref = roomsHref(date, guests);

  const { data, room } = availability.data ?? {};
  const check = data && room
    ? validateRequestedSlot({ room, date, startTime, endTime, guests, hours: data, window: data.bookingWindow, now })
    : !requestedWindow ? { ok: false as const, reason: 'INVALID_TIME_RANGE' as const }
      : !selectedRoomId || availability.data === null ? { ok: false as const, reason: 'NOT_FOUND' as const } : null;
  const slot: BookingSlot | null = check?.ok && room ? { room, date, start: check.start, end: check.end, minutes: check.minutes, estimate: room.estimate } : null;

  const sendCode = (email: string, onSent: (sent: EmailChallenge & { email: string; issuedAt: number }) => void) =>
    requestCode.mutate({ email }, { onSuccess: (sent) => onSent({ ...sent, email, issuedAt: Date.now() }) });

  const submitContact = (value: BookingContact, values: BookingContactValues) => {
    saveContactDraft(values);
    setFormValues(values);
    setContact(value);
    createBooking.reset();
    sendCode(value.email ?? '', (sent) => { setVerification(sent); setResent(false); setStep('verify'); });
  };

  const verify = (code: string) => {
    if (!slot || !contact || !verification) return;
    // A second click in the same tick is ignored until the request has finished (K2: the code is consumed once).
    void singleFlight(() => createBooking.mutateAsync({
      roomId: slot.room.id, date, startTime, endTime, guestCount: contact.guestCount, contactName: contact.contactName,
      phone: contact.phone, email: contact.email ?? '', challenge: verification.challenge, code,
    }).then(
      (booking) => {
        setResult(booking);
        setVerification(null);
        setStep('review');
        setToast({ id: Date.now(), text: t('roomBookings.bookedToast', { code: booking.booking.bookingCode }) });
      },
      (error) => {
        const errorCode = apiErrorCode(error);
        if (errorCode && (slotErrorCodes.has(errorCode) || errorCode === 'INVALID_INPUT')) router.push(roomsHref(date, guests, errorCode));
      },
    ));
  };

  const verifyError = createBooking.error
    ? t(roomBookingErrorKey(createBooking.error))
    : requestCode.error && step === 'verify' ? t(roomBookingErrorKey(requestCode.error)) : null;

  if (result) {
    return (
      <div className={classes.page}>
        <Text component="h1" className={classes.pageTitle}>{t('roomBookings.guest.bookedTitle', { code: result.booking.bookingCode })}</Text>
        {result.deliveryStatus === 'FAILED' && (
          <Text size="sm" className={classes.warning} role="status">{t('roomBookings.guest.emailFailed', { code: result.booking.bookingCode })}</Text>
        )}
        <BookingCard booking={result.booking}>
          <Stack gap="sm">
            <Button component={Link} href={backHref} size="md" fullWidth>{t('roomBookings.guest.backToRooms')}</Button>
            <Button component={Link} href={guestLookupPath} variant="default" size="md" fullWidth>{t('roomBookings.guest.lookupLink')}</Button>
          </Stack>
        </BookingCard>
        <FeedbackToast message={toast} onClose={closeToast} />
      </div>
    );
  }

  return (
    <div className={classes.page}>
      {rejectedRange && !data ? (
        <div className={classes.stateBox} role="alert">
          <Text component="h1" className={classes.pageTitle}>{t('roomBookings.guest.invalidTitle')}</Text>
          <Text size="sm">{t('roomBookings.guest.invalid.INVALID_TIME_RANGE')}</Text>
          <Button component={Link} href={backHref} variant="default" size="md">{t('roomBookings.guest.backToSchedule')}</Button>
        </div>
      ) : availability.isError && !data ? (
        <div className={classes.stateBox} role="alert">
          <Text size="sm">{t('roomBookings.grid.error')}</Text>
          <Button variant="default" size="md" onClick={() => availability.refetch()}>{t('roomBookings.grid.retry')}</Button>
        </div>
      ) : !check ? (
        <div className={classes.stateBox}><Loader size="sm" aria-label={t('roomBookings.loading')} /></div>
      ) : !slot ? (
        <div className={classes.stateBox} role="alert">
          <Text component="h1" className={classes.pageTitle}>{t('roomBookings.guest.invalidTitle')}</Text>
          <Text size="sm">{t(`roomBookings.guest.invalid.${check.ok ? 'NOT_FOUND' : check.reason}`)}</Text>
          <Button component={Link} href={backHref} variant="default" size="md">{t('roomBookings.guest.backToSchedule')}</Button>
        </div>
      ) : (
        <Stack gap="md">
          <BookingSlotSummary slot={slot} showCapacity />
          <Button size="md" fullWidth onClick={() => { requestCode.reset(); setStep('contact'); }}>{t('roomBookings.guest.book')}</Button>
          <Button component={Link} href={backHref} variant="default" size="md" fullWidth>{t('roomBookings.guest.backToSchedule')}</Button>
        </Stack>
      )}

      <Modal opened={step === 'contact' && slot !== null} onClose={() => setStep('review')} size={440} centered title={t('roomBookings.guest.book')} closeButtonProps={{ 'aria-label': t('roomBookings.close') }}>
        {slot && (
          <Stack gap="lg">
            <BookingSlotSummary slot={slot} />
            <BookingContactForm
              channel="ONLINE"
              initialValues={formValues ?? contactDraft(Math.min(guests, slot.room.capacity))}
              maxGuests={slot.room.capacity}
              submitLabel={t('roomBookings.guest.verifyAndBook')}
              submitting={requestCode.isPending}
              error={requestCode.error ? t(roomBookingErrorKey(requestCode.error)) : null}
              onSubmit={submitContact}
            />
          </Stack>
        )}
      </Modal>
      {verification && (
        <VerificationDialog
          key={verification.challenge}
          opened={step === 'verify'}
          title={t('roomBookings.verify.bookingTitle')}
          email={verification.email}
          conditions={verification.conditions}
          resendAvailableAt={verification.issuedAt + 60_000}
          verifying={createBooking.isPending}
          resending={requestCode.isPending}
          error={verifyError}
          notice={resent ? t('roomBookings.verify.resent') : null}
          onBack={() => { createBooking.reset(); setStep('contact'); }}
          onResend={() => {
            createBooking.reset();
            sendCode(contact?.email ?? '', (sent) => { setVerification(sent); setResent(true); });
          }}
          onVerify={verify}
        />
      )}
      <FeedbackToast message={toast} onClose={closeToast} />
    </div>
  );
}
