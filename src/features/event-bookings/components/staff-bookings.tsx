'use client';

import { useState } from 'react';
import { Alert, Button, Group, NativeSelect, Paper, Stack, TextInput, Title } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { readStaffLoginMarker, sessionQuery } from '@/features/auth/api/auth.api';
import { useProgramAccess } from '@/features/events/hooks/use-programs';
import { programRequest, verifyProgramSession } from '@/features/events/api/programs.queries';
import { staffBookingActions } from '../api/staff-bookings.api';
import { staffBookingKey } from '../api/booking-queries';
import { creationKey } from '../api/pending-attempt';
import { usePendingAttempt } from '../hooks/use-pending-attempt';
import { staffSearch, type StaffSearch } from '../schemas/booking.schema';
import { BookingForm } from './booking-form';
import { BookingResults } from './booking-results';

export function StaffBookings({ programId, bookingAllowed }: { programId: number; bookingAllowed: boolean }) {
  const { scope, allowed, session } = useProgramAccess();
  if (!allowed || !scope || !session) return null;
  return <StaffPanel key={[scope.accountId, scope.generation, session.loginMarker, programId].join('/')} scope={scope}
    sessionId={session.sessionId} reviewedLogin={session.loginMarker} programId={programId} bookingAllowed={bookingAllowed} />;
}
function StaffPanel({ scope, sessionId, reviewedLogin, programId, bookingAllowed }: {
  scope: NonNullable<ReturnType<typeof useProgramAccess>['scope']>; programId: number; bookingAllowed: boolean;
  sessionId?: string; reviewedLogin?: string;
}) {
  const { t } = useTranslation('bookings');
  const client = useQueryClient();
  const [started, setStarted] = useState(false);
  const [by, setBy] = useState<StaffSearch['by']>('CODE');
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [search, setSearch] = useState<StaffSearch | null>(null);
  const attemptKey = creationKey(programId, scope.accountId);
  const pending = usePendingAttempt(attemptKey);
  const api = staffBookingActions(programId, sessionId);
  async function authorized<T>(fn: () => Promise<T>, access: 'write' | AbortSignal) {
    const signal = access === 'write' ? undefined : access;
    try { await verifyProgramSession(client, scope); }
    catch { throw new ApiError(0, 'STAFF_SESSION_CHECK'); }
    signal?.throwIfAborted();
    if (access === 'write' && !reviewedLogin) throw new ApiError(0, 'STAFF_SESSION_CHECK');
    if (readStaffLoginMarker() !== reviewedLogin) throw new ApiError(409, 'STAFF_SESSION_CHANGED');
    const result = await programRequest(client, scope, fn, signal);
    if (readStaffLoginMarker() !== reviewedLogin) {
      void client.invalidateQueries({ queryKey: sessionQuery.queryKey });
      throw new Error('Staff login changed while the booking request was in flight');
    }
    return result;
  }
  return <Stack>
    {(bookingAllowed || pending) && !started && <Button onClick={() => setStarted(true)}>{t('staffCreate')}</Button>}
    {started && <Paper withBorder p="md"><BookingForm attemptKey={attemptKey} programId={programId} available={bookingAllowed} onDone={() => setStarted(false)} mode={{
      staff: true, create: input => authorized(() => api.create(input), 'write'),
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
    {search && <BookingResults key={JSON.stringify(search)} staffId={scope.accountId} scope={[...staffBookingKey, scope.accountId, scope.generation, programId, search]}
      list={(page, size, signal) => authorized(() => api.list(search, page, size, signal), signal)}
      cancel={(code, reason) => authorized(() => api.cancel(code, reason), 'write')} resend={code => authorized(() => api.resend(code), 'write')} />}
  </Stack>;
}
