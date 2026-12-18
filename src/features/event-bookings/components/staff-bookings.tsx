'use client';

import { useState, type ReactNode } from 'react';
import { Alert, Button, Group, NativeSelect, Paper, Stack, TextInput, Title } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useProgramAccess } from '@/features/events/hooks/use-programs';
import { programRequest, verifyProgramSession } from '@/features/events/api/programs.queries';
import { staffBookingActions } from '../api/staff-bookings.api';
import { staffBookingKey } from '../api/booking-queries';
import { staffSearch, type StaffSearch, type StaffBooking } from '../schemas/booking.schema';
import { BookingForm } from './booking-form';
import { BookingResults } from './booking-results';

type Props = { programId: number; bookingAllowed: boolean; bookingAction?: (booking: StaffBooking) => ReactNode };
export function StaffBookings(props: Props) {
  const { scope, allowed } = useProgramAccess();
  if (!allowed || !scope) return null;
  return <StaffPanel key={[scope.accountId, scope.generation, props.programId].join('/')} scope={scope} {...props} />;
}
function StaffPanel({ scope, programId, bookingAllowed, bookingAction }: Props & {
  scope: NonNullable<ReturnType<typeof useProgramAccess>['scope']>;
}) {
  const { t } = useTranslation('bookings');
  const client = useQueryClient();
  const [started, setStarted] = useState(false);
  const [by, setBy] = useState<StaffSearch['by']>('CODE');
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [search, setSearch] = useState<StaffSearch | null>(null);
  const api = staffBookingActions(programId);
  async function authorized<T>(fn: () => Promise<T>, signal?: AbortSignal) {
    try { await verifyProgramSession(client, scope); }
    catch { throw new ApiError(0, 'STAFF_SESSION_CHECK'); }
    signal?.throwIfAborted();
    return programRequest(client, scope, fn, signal);
  }
  return <Stack>
    {bookingAllowed && !started && <Button onClick={() => setStarted(true)}>{t('staffCreate')}</Button>}
    {started && <Paper withBorder p="md"><BookingForm programId={programId} available={bookingAllowed} onDone={() => setStarted(false)} mode={{
      staff: true, create: input => authorized(() => api.create(input)),
      lookupPhone: phone => {
        setBy('PHONE'); setValue(phone); setInvalid(false);
        setSearch({ by: 'PHONE', value: phone });
        void client.invalidateQueries({ queryKey: [...staffBookingKey, scope.accountId, scope.generation, programId] });
      },
    }} /></Paper>}
    <Title order={3}>{t('staffLookup')}</Title>
    <form onSubmit={event => {
      event.preventDefault();
      const parsed = staffSearch.safeParse({ by, value: value.trim() });
      setInvalid(!parsed.success);
      if (parsed.success) {
        setSearch(parsed.data);
        void client.invalidateQueries({ queryKey: [...staffBookingKey, scope.accountId, scope.generation, programId, parsed.data] });
      }
    }}><Stack><Group align="end">
      <NativeSelect label={t('searchBy')} value={by} data={(['CODE', 'EMAIL', 'PHONE'] as const).map(item => ({ value: item, label: t(item) }))}
        onChange={event => { setBy(event.currentTarget.value as StaffSearch['by']); setSearch(null); setInvalid(false); }} />
      <TextInput label={t('searchValue')} value={value} required error={invalid && t('errors.INVALID_INPUT')}
        onChange={event => { setValue(event.currentTarget.value); setSearch(null); setInvalid(false); }} />
      <Button type="submit">{t('search')}</Button>
    </Group></Stack></form>
    {!bookingAllowed && !started && <Alert>{t('errors.EVENT_REGISTRATION_CLOSED')}</Alert>}
    {search && <BookingResults key={JSON.stringify(search)} staff bookingAction={bookingAction} scope={[...staffBookingKey, scope.accountId, scope.generation, programId, search]}
      list={(page, size, signal) => authorized(() => api.list(search, page, size, signal), signal)}
      cancel={(code, reason) => authorized(() => api.cancel(code, reason))} resend={code => authorized(() => api.resend(code))} />}
  </Stack>;
}
