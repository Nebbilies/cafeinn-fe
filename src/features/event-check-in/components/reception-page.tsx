'use client';

import { useState, useSyncExternalStore } from 'react';
import { Alert, Badge, Button, Card, Group, Paper, SimpleGrid, Stack, Tabs, Text, Title } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { readStaffLoginMarker, sessionQuery } from '@/features/auth/api/auth.api';
import { StaffBookings } from '@/features/event-bookings';
import { useProgramAccess, useProgramDetail, usePrograms } from '@/features/events/hooks/use-programs';
import { PortalPageHeader } from '@/features/portal/components/portal-page-header';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useDeadline } from '@/shared/hooks/use-deadline';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { useAdmissionContext, useReceptionAccess, useRecordArrival, type Reception } from '../hooks/use-admissions';
import { ArrivalForm, type ArrivalTarget } from './arrival-form';
import { AttendanceDialog, AttendanceHistory } from './attendance-history';
import { ReadState, ReceptionPagination, SearchForm, useReceptionList } from './reception-list';
import classes from './reception.module.css';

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
      <ul className={classes.rows}>{result.data.items.map(program => <li key={program.id} className={classes.row}>
        <Stack gap={4}>
          <Text fw={600}>{program.name}</Text>
          <Group gap="xs" c="dimmed"><CafeIcon name="calendar" /><Text size="sm">{formatEventTime(program.startsAt, i18n.language)}</Text></Group>
        </Stack>
        <Button variant="light" aria-label={t('openNamedEvent', { name: program.name })} onClick={() => select(program.id)}>{t('openEvent')}</Button>
      </li>)}</ul>
      <ReceptionPagination list={list} label={t('chooseEvent')} result={result.data} />
    </>}
  </Stack>;
}

function ReceptionDesk({ desk, back }: { desk: Reception; back: () => void }) {
  const { t, i18n } = useTranslation('admissions');
  const money = useFormatMoney();
  const program = useProgramDetail(desk.programId);
  const context = useAdmissionContext(desk, program.data?.specialEvent?.holdUntil);
  const { outcome, submit, resolveAfterReview, clearNotice } = useRecordArrival(desk);
  const [tab, setTab] = useState<string | null>('history');
  const [review, setReview] = useState<{ target: ArrivalTarget; price: number } | null>(null);
  const [attendance, setAttendance] = useState<{ id: number; reference?: string } | null>(null);
  const offer = context.isSuccess && context.data.programId === desk.programId ? context.data : undefined;
  const event = program.isSuccess ? program.data : undefined;
  const pending = outcome?.status === 'sending' || outcome?.status === 'unknown';
  const closed = useDeadline(Date.parse(offer?.closesAt ?? ''));
  const admissionOpen = offer?.canAdmit && !closed;
  const paused = offer?.reason === 'EVENT_ADMISSION_UPDATING';
  const canAdmit = !!(desk.sessionId && desk.loginMarker && event && admissionOpen && !context.isPaused && !pending);
  function begin(target: ArrivalTarget) {
    if (canAdmit && offer) {
      clearNotice();
      setAttendance(null);
      setReview({ target, price: offer.surchargePerPerson });
    }
  }
  return <Stack>
    <Group justify="space-between" align="flex-start">
      <Stack gap={6}>
        {event && <Title order={2}>{event.name}</Title>}
        {offer && <Group gap="xs">
          <Badge variant="light" color={admissionOpen ? 'success' : paused ? 'warning' : 'neutral'}>
            {t(admissionOpen ? 'open' : paused ? 'paused' : 'closed')}
          </Badge>
          <Group gap={6} c="dimmed" wrap="nowrap" align="flex-start"><CafeIcon name="clock" />
            <Text size="sm">{formatEventTime(offer.opensAt, i18n.language)} – {formatEventTime(offer.closesAt, i18n.language)} (GMT+7)</Text>
          </Group>
        </Group>}
      </Stack>
      <Button variant="subtle" onClick={back}>{t('changeEvent')}</Button>
    </Group>
    <ReadState query={program} /><ReadState query={context} />
    {offer && <Paper withBorder p="md"><Stack>
      {offer.reason && <Text>{t('errors.' + offer.reason)}</Text>}
      <SimpleGrid component="dl" className={classes.metrics} cols={{ base: 2, sm: 4 }}>{(['capacity', 'arrived', 'held', 'remaining'] as const).map(field =>
        <div key={field} className={field === 'remaining' ? classes.remaining : undefined}><dt>{t(field)}</dt><dd>{offer[field]}</dd></div>)}</SimpleGrid>
      <Group justify="space-between">
        <Text size="sm">{t('unitPrice')}: <strong>{money(offer.surchargePerPerson)}</strong></Text>
        <Button className={classes.primaryAction} leftSection={<CafeIcon name="plus" />} disabled={!canAdmit || offer.remaining === 0}
          onClick={() => begin({ kind: 'direct' })}>{t('newArrival')}</Button>
      </Group>
    </Stack></Paper>}
    {outcome?.status === 'sending' && <Text role="status">{t('sending')}</Text>}
    {outcome?.status === 'unknown' && <Alert color="warning" role="alert" icon={<CafeIcon name="info" />}><Stack gap="xs">
      <Text>{t('unknown')}</Text>
      <Text size="sm" className={classes.reference}>{t('operationId', { id: outcome.request.body.operationId })}</Text>
      <Text fw={600}>{outcome.request.kind === 'booking' ? outcome.request.body.bookingCode : outcome.request.kind === 'direct' ? outcome.request.body.contactName : t('attendance', { id: outcome.request.attendanceId })}</Text>
      <dl className={classes.facts}>
        <div><dt>{t('guestCount')}</dt><dd>{outcome.request.body.guestCount}</dd></div>
        <div><dt>{t('batchCharge')}</dt><dd>{money(outcome.request.body.expectedSurchargePerPerson * outcome.request.body.guestCount)}</dd></div>
      </dl>
      {outcome.code && <Text>{t(['errors.' + outcome.code, 'bookings:errors.' + outcome.code, 'retryHint'])}</Text>}
      <Group><Button className={classes.primaryAction} onClick={() => submit(outcome.request)}>{t('retryBatch')}</Button></Group>
    </Stack></Alert>}
    {outcome?.status === 'rejected' && !review && <Alert color="error" role="alert">{t(['errors.' + outcome.code, 'bookings:errors.' + outcome.code, 'writeError'])}</Alert>}
    {outcome?.status === 'recorded' && <Alert color="success" role="status" title={t(outcome.receipt.replayed ? 'replayed' : 'recorded')}>
      <Group justify="space-between" align="flex-start">
        <Stack gap="xs">
          {outcome.receipt.replayed && <Text size="sm">{t('replayedHint')}</Text>}
          <Text fw={600}>{t('batchIdentifier', { id: outcome.receipt.checkInId })}</Text>
          <Text size="sm" className={classes.reference}>{t('operationId', { id: outcome.operationId })}</Text>
          <dl className={classes.facts}>
            <div><dt>{t('guestCount')}</dt><dd>{outcome.receipt.guestCount}</dd></div>
            <div><dt>{t('batchCharge')}</dt><dd>{money(outcome.receipt.amount)}</dd></div>
            {outcome.receipt.bookingCode && <>
              <div><dt>{t('bookingCode')}</dt><dd>{outcome.receipt.bookingCode}</dd></div>
              <div><dt>{t('arrived')}</dt><dd>{outcome.receipt.bookingArrivedGuestCount}</dd></div>
              <div><dt>{t('held')}</dt><dd>{outcome.receipt.bookingHeldGuestCount}</dd></div>
            </>}
          </dl>
        </Stack>
        <Button variant="subtle" leftSection={<CafeIcon name="eye" />}
          onClick={() => setAttendance({ id: outcome.receipt.attendanceId, reference: outcome.operationId })}>{t('originalReceipt')}</Button>
      </Group></Alert>}
    <Tabs value={tab} onChange={setTab} keepMounted={false}>
      <Tabs.List><Tabs.Tab value="history">{t('history')}</Tabs.Tab><Tabs.Tab value="bookings">{t('bookings')}</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="history" pt="md">
        <Card withBorder p={{ base: 'sm', sm: 'md' }}>
          <AttendanceHistory desk={desk} open={(id, reference) => setAttendance({ id, reference })} />
        </Card>
      </Tabs.Panel>
      <Tabs.Panel value="bookings" pt="md">{event && <Card withBorder><StaffBookings programId={desk.programId} bookingAllowed={event.bookingAllowed} visible={tab === 'bookings'}
        bookingAction={booking => <Button disabled={!canAdmit || !booking.heldGuestCount || !(booking.phone || booking.email)}
          onClick={() => begin({ kind: 'booking', booking })}>{t('bookedArrival')}</Button>} /></Card>}</Tabs.Panel>
    </Tabs>
    {attendance && <AttendanceDialog desk={desk} id={attendance.id} reference={attendance.reference} close={() => setAttendance(null)}
      onReconciled={resolveAfterReview}
      append={canAdmit && offer && offer.remaining > 0 ? attendance => begin({ kind: 'batch', attendance }) : undefined} />}
    {review && event && <ArrivalForm desk={desk} target={review.target} unitPrice={review.price} offer={context.isPaused ? undefined : offer}
      busy={outcome?.status === 'sending'} rejection={outcome?.status === 'rejected' ? outcome : undefined}
      updatePrice={price => setReview({ ...review, price })}
      close={() => setReview(null)} submit={request => submit(request, { onSuccess: result => {
        if (result?.status === 'recorded' || result?.status === 'unknown') setReview(null);
      } })} />}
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
  return <><PortalPageHeader title={t('title')} /><Stack className={classes.workspace} p={{ base: 'md', sm: 'lg' }}>
    {allowed && !verified && <Alert role="alert">{t('bookings:errors.STAFF_SESSION_CHECK')}
      <Button onClick={() => void client.invalidateQueries({ queryKey: sessionQuery.queryKey, exact: true })}>{t('retry')}</Button></Alert>}
    {allowed && scope
    ? <ReceptionWorkspace key={[scope.accountId, scope.generation, verified && marker].join('/')} scope={scope}
        sessionId={session?.sessionId} loginMarker={verified ? marker : undefined} />
    : <Alert role="alert">{t('errors.FORBIDDEN')}</Alert>}</Stack></>;
}
