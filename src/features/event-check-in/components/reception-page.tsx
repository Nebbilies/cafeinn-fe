'use client';

import { useState, useSyncExternalStore } from 'react';
import { Alert, Badge, Button, Card, Group, Modal, Paper, SimpleGrid, Stack, Tabs, Text, Title } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { readStaffLoginMarker, sessionQuery } from '@/features/auth/api/auth.api';
import { StaffBookings } from '@/features/event-bookings';
import { useProgramAccess, useProgramDetail, usePrograms } from '@/features/events/hooks/use-programs';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useDeadline } from '@/shared/hooks/use-deadline';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { useAdmissionContext, useReceptionAccess, useRecordArrival, type Reception } from '../hooks/use-admissions';
import { ArrivalForm, type ArrivalTarget } from './arrival-form';
import { AttendanceDialog, AttendanceHistory } from './attendance-history';
import { ReadState, ReceptionPagination, SearchForm, useReceptionList } from './reception-list';

function EventPicker({ select }: { select: (id: number) => void }) {
  const { t, i18n } = useTranslation('admissions');
  const list = useReceptionList();
  const result = usePrograms({ page: list.page, pageSize: list.size, search: list.search,
    kind: 'SPECIAL', areaId: null, status: null, from: null, to: null, sort: 'startsAt.desc' });
  if (result.isSuccess && result.isFetchedAfterMount && result.fetchStatus === 'idle') {
    const last = Math.max(1, result.data.pagination.totalPages);
    if (list.page > last) list.setPage(last);
  }
  return <Stack><Title order={2}>{t('chooseEvent')}</Title>
    <SearchForm label={t('eventName')} onSearch={list.find} />
    <ReadState query={result} />
    {result.isSuccess && <>
      {!result.data.items.length && <Text>{t('emptyEvents')}</Text>}
      {result.data.items.map(program => <Paper key={program.id} withBorder p="md"><Group justify="space-between">
        <Stack gap={2}><Text fw={600}>{program.name}</Text><Text size="sm">{formatEventTime(program.startsAt, i18n.language)}</Text></Stack>
        <Button variant="light" onClick={() => select(program.id)}>{t('openEvent')}</Button>
      </Group></Paper>)}
      <ReceptionPagination list={list} label={t('chooseEvent')} result={result.data} />
    </>}
  </Stack>;
}

function ReceptionDesk({ desk, back }: { desk: Reception; back: () => void }) {
  const { t, i18n } = useTranslation('admissions');
  const money = useFormatMoney();
  const program = useProgramDetail(desk.programId);
  const context = useAdmissionContext(desk, program.data?.specialEvent?.holdUntil);
  const { outcome, submit, resolveAfterReview } = useRecordArrival(desk);
  const session = useQuery({ ...sessionQuery, enabled: false });
  const tableAccess = session.data?.permissions.some(p => p === 'tables.manage' || p === 'sales.manage') ?? false;
  const [tab, setTab] = useState<string | null>('history');
  const [review, setReview] = useState<{ target: ArrivalTarget; price: number } | null>(null);
  const [attendanceId, setAttendanceId] = useState<number | null>(null);
  const [receiptReference, setReceiptReference] = useState<string>();
  const [reconciling, setReconciling] = useState<string | null>(null);
  const offer = context.isSuccess && context.data.programId === desk.programId ? context.data : undefined;
  const event = program.isSuccess ? program.data : undefined;
  const pending = outcome?.status === 'sending' || outcome?.status === 'unknown';
  const closed = useDeadline(Date.parse(offer?.closesAt ?? ''));
  const canAdmit = !!(desk.sessionId && desk.loginMarker && event && offer?.canAdmit && context.fetchStatus === 'idle' && !pending && !closed);
  function openAttendance(id: number, reference?: string) {
    setAttendanceId(id);
    setReceiptReference(reference);
  }
  function begin(target: ArrivalTarget) {
    if (canAdmit && offer) {
      setAttendanceId(null);
      setReview({ target, price: offer.surchargePerPerson });
    }
  }
  return <Stack>
    <Group justify="space-between"><Title order={2}>{event?.name}</Title>
      <Button variant="subtle" onClick={back}>{t('changeEvent')}</Button></Group>
    <ReadState query={program} /><ReadState query={context} />
    {offer && <Paper withBorder p="md"><Stack>
      <Group justify="space-between"><Badge color={offer.canAdmit ? 'green' : 'gray'}>{t(offer.canAdmit ? 'open' : 'closed')}</Badge>
        <Text size="sm">{formatEventTime(offer.opensAt, i18n.language)} – {formatEventTime(offer.closesAt, i18n.language)} (GMT+7)</Text></Group>
      {offer.reason && <Text>{t('errors.' + offer.reason)}</Text>}
      <SimpleGrid cols={{ base: 2, sm: 4 }}>{(['capacity', 'arrived', 'held', 'remaining'] as const).map(field =>
        <div key={field}><Text size="sm" c="dimmed">{t(field)}</Text><Text fw={700} size="xl">{offer[field]}</Text></div>)}</SimpleGrid>
      <Group justify="space-between"><Text>{t('price', { amount: money(offer.surchargePerPerson) })}</Text>
        <Button disabled={!canAdmit || offer.remaining === 0} onClick={() => begin({ kind: 'direct' })}>{t('newArrival')}</Button></Group>
    </Stack></Paper>}
    {outcome?.status === 'sending' && <Text role="status">{t('sending')}</Text>}
    {outcome?.status === 'unknown' && <Alert color="yellow" role="alert"><Stack gap="xs">
      <Text>{t('unknown')}</Text>
      <Text>{t('operationId', { id: outcome.request.body.operationId })}</Text>
      <Text>{t('pendingBatch', { count: outcome.request.body.guestCount, amount: money(outcome.request.body.expectedSurchargePerPerson * outcome.request.body.guestCount) })}
        {' · '}{outcome.request.kind === 'booking' ? outcome.request.body.bookingCode : outcome.request.kind === 'direct' ? outcome.request.body.contactName : t('attendance', { id: outcome.request.attendanceId })}</Text>
      {outcome.code && <Text>{t(['errors.' + outcome.code, 'bookings:errors.' + outcome.code, 'retryHint'])}</Text>}
      <Group><Button onClick={() => submit(outcome.request)}>{t('retryBatch')}</Button>
        <Button variant="subtle" onClick={() => setReconciling(outcome.request.body.operationId)}>{t('resolve')}</Button></Group></Stack></Alert>}
    {reconciling && <Modal opened onClose={() => setReconciling(null)} title={t('resolve')}>
      <Stack><Text>{t('operationId', { id: reconciling })}</Text><Text>{t('resolveHint')}</Text><Button onClick={() => {
        resolveAfterReview(reconciling); setReconciling(null);
      }}>{t('resolved')}</Button></Stack></Modal>}
    {outcome?.status === 'rejected' && <Alert color="error" role="alert">{t(['errors.' + outcome.code, 'bookings:errors.' + outcome.code, 'writeError'])}</Alert>}
    {outcome?.status === 'recorded' && <Alert color="green" role="status" title={t(outcome.receipt.replayed ? 'replayed' : 'recorded')}>
      <Group justify="space-between"><Text>{t('receipt', { id: outcome.receipt.checkInId, count: outcome.receipt.guestCount, amount: money(outcome.receipt.amount) })}</Text>
        <Button variant="subtle" onClick={() => openAttendance(outcome.receipt.attendanceId, outcome.operationId)}>{t('originalReceipt')}</Button></Group>
      <Text size="sm">{t('operationId', { id: outcome.operationId })}</Text>
      {outcome.receipt.bookingCode && <Text size="sm">{t('receiptBooking', { code: outcome.receipt.bookingCode,
        arrived: outcome.receipt.bookingArrivedGuestCount, held: outcome.receipt.bookingHeldGuestCount })}</Text>}</Alert>}
    <Tabs value={tab} onChange={setTab} keepMounted={false}>
      <Tabs.List><Tabs.Tab value="history">{t('history')}</Tabs.Tab><Tabs.Tab value="bookings">{t('bookings')}</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="history" pt="md"><AttendanceHistory desk={desk} open={openAttendance} reconcile={setReconciling} /></Tabs.Panel>
      <Tabs.Panel value="bookings" pt="md">{event && <Card withBorder><StaffBookings programId={desk.programId} bookingAllowed={event.bookingAllowed} visible={tab === 'bookings'}
        bookingAction={booking => <Button disabled={!canAdmit || !booking.heldGuestCount || !(booking.phone || booking.email)}
          onClick={() => begin({ kind: 'booking', booking })}>{t('bookedArrival')}</Button>} /></Card>}</Tabs.Panel>
    </Tabs>
    {attendanceId !== null && <AttendanceDialog desk={desk} id={attendanceId} reference={receiptReference} close={() => setAttendanceId(null)}
      onReconciled={resolveAfterReview}
      append={canAdmit && offer && offer.remaining > 0 ? attendance => begin({ kind: 'batch', attendance }) : undefined} />}
    {review && event && <ArrivalForm desk={desk} target={review.target} unitPrice={review.price} offer={context.isPaused ? undefined : offer}
      areaId={event.areaId} tableAccess={tableAccess} close={() => setReview(null)} submit={request => { setReview(null); submit(request); }} />}
  </Stack>;
}

function SelectedReception({ desk, back }: { desk: Reception; back: () => void }) {
  const { t } = useTranslation('admissions');
  const { denied, recheck } = useReceptionAccess(desk);
  if (denied) return <Alert role="alert"><Text>{t('errors.FORBIDDEN')}</Text><Group>
    <Button onClick={() => recheck.mutate()} loading={recheck.isPending}>{t('retry')}</Button>
    <Button variant="subtle" onClick={back}>{t('changeEvent')}</Button>
  </Group></Alert>;
  return <ReceptionDesk desk={desk} back={back} />;
}
function ReceptionWorkspace(login: Omit<Reception, 'programId'>) {
  const [programId, setProgramId] = useState<number | null>(null);
  return programId === null ? <EventPicker select={setProgramId} /> :
    <SelectedReception key={programId} desk={{ programId, ...login }} back={() => setProgramId(null)} />;
}
function subscribeLogin(listener: () => void) {
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}
export function ReceptionPage() {
  const { t } = useTranslation('admissions');
  const { scope, allowed, session } = useProgramAccess();
  const marker = useSyncExternalStore(subscribeLogin, readStaffLoginMarker, () => undefined);
  const verified = !!session?.sessionId && !!marker && marker === session.loginMarker;
  const client = useQueryClient();
  return <><PortalPageHeader title={t('title')} /><Stack p="lg">
    {allowed && !verified && <Alert role="alert">{t('bookings:errors.STAFF_SESSION_CHECK')}
      <Button onClick={() => void client.invalidateQueries({ queryKey: sessionQuery.queryKey, exact: true })}>{t('retry')}</Button></Alert>}
    {allowed && scope
    ? <ReceptionWorkspace key={[scope.accountId, scope.generation, verified && marker].join('/')} scope={scope}
        sessionId={session?.sessionId} loginMarker={verified ? marker : undefined} />
    : <Alert role="alert">{t('errors.FORBIDDEN')}</Alert>}</Stack></>;
}
