'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { Button, NumberInput, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import {
  validateBookingContact,
  type BookingChannel, type BookingContactErrors, type BookingContactValues,
} from '../schemas/room-booking.schema';

export type BookingContact = { contactName: string; phone: string; email: string | null; guestCount: number };

type BookingContactFormProps = {
  channel: BookingChannel;
  initialValues: BookingContactValues;
  maxGuests: number;
  submitLabel: string;
  submitting: boolean;
  /** Translated error from the last submission, shown above the submit button. */
  error: string | null;
  /** What resolves the error, shown after it. */
  errorAction?: ReactNode;
  /** Walk-in check-in (D2): no email field, no booking note, "actual guests". */
  walkIn?: boolean;
  onSubmit: (contact: BookingContact, values: BookingContactValues) => void;
};

/** Contact fields for KH09 (online: email required) and BH09 (staff-assisted: email optional). */
export function BookingContactForm({ channel, initialValues, maxGuests, submitLabel, submitting, error, errorAction, walkIn = false, onSubmit }: BookingContactFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<BookingContactErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const options = { channel, maxGuests };

  const update = (change: Partial<BookingContactValues>) => {
    const next = { ...values, ...change };
    setValues(next);
    if (submitted) setErrors(validateBookingContact(next, options).errors);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const result = validateBookingContact(values, options);
    setErrors(result.errors);
    if (result.data) onSubmit(result.data, values);
  };
  const fieldError = (field: keyof BookingContactErrors) => (errors[field] ? t(errors[field], { max: maxGuests }) : undefined);

  return (
    <form onSubmit={submit} noValidate>
      <Stack gap="md">
        <TextInput size="md" label={t('roomBookings.form.name')} withAsterisk autoComplete="name" maxLength={100} value={values.contactName} error={fieldError('contactName')} onChange={(event) => update({ contactName: event.currentTarget.value })} data-autofocus />
        {!walkIn && <TextInput size="md" type="email" label={channel === 'ONLINE' ? t('roomBookings.form.email') : t('roomBookings.form.emailOptional')} withAsterisk={channel === 'ONLINE'} autoComplete="email" maxLength={100} value={values.email} error={fieldError('email')} onChange={(event) => update({ email: event.currentTarget.value })} />}
        <TextInput size="md" type="tel" label={t('roomBookings.form.phone')} withAsterisk autoComplete="tel" inputMode="tel" value={values.phone} error={fieldError('phone')} onChange={(event) => update({ phone: event.currentTarget.value })} />
        <NumberInput size="md" label={walkIn ? t('roomBookings.rental.checkIn.guestCount') : t('roomBookings.form.guestCount')} withAsterisk min={1} max={maxGuests} allowDecimal={false} allowNegative={false} allowLeadingZeros={false} value={values.guestCount} error={fieldError('guestCount')} onChange={(value) => update({ guestCount: value })} />
        {!walkIn && <Text size="sm" c="dimmed">{t('roomBookings.form.note')}</Text>}
        {error && <Text size="sm" c="var(--cafe-status-error)" role="alert">{error}{errorAction && <> {errorAction}</>}</Text>}
        <Button type="submit" size="md" fullWidth loading={submitting}>{submitLabel}</Button>
      </Stack>
    </form>
  );
}
