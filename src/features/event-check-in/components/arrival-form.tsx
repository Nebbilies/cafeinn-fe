import { useState } from 'react';
import { Alert, Button, Checkbox, Group, Modal, NativeSelect, NumberInput, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useDeadline } from '@/shared/hooks/use-deadline';
import type { StaffBooking } from '@/features/event-bookings/schemas/booking.schema';
import type { AdmissionContext, AdmissionRequest, Attendance, DirectSource } from '../api/admissions.api';
import type { Reception } from '../hooks/use-admissions';
import { TablePicker } from './table-picker';

export type ArrivalTarget = { kind: 'booking'; booking: StaffBooking } | { kind: 'direct' } | { kind: 'batch'; attendance: Attendance };
export function ArrivalForm({ desk, target, unitPrice, offer, areaId, tableAccess, close, submit }: {
  desk: Reception; target: ArrivalTarget; unitPrice: number; offer?: AdmissionContext;
  areaId: number; tableAccess: boolean; close: () => void; submit: (request: AdmissionRequest) => void;
}) {
  const { t } = useTranslation('admissions');
  const money = useFormatMoney();
  const [count, setCount] = useState<string | number>(1);
  const [source, setSource] = useState<DirectSource>('WALK_IN');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [contactType, setContactType] = useState<'PHONE' | 'EMAIL'>(target.kind === 'booking' && !target.booking.phone ? 'EMAIL' : 'PHONE');
  const [verifiedContact, setVerifiedContact] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [operationId] = useState(() => crypto.randomUUID());
  const [newGuests, setNewGuests] = useState(false);
  const [table, setTable] = useState<string | null>(null);
  const booked = target.kind === 'booking' ? target.booking : undefined;
  const max = booked ? booked.heldGuestCount : offer?.remaining ?? 0;
  const title = { booking: 'bookedArrival', batch: 'append', direct: 'newArrival' }[target.kind];
  const amount = typeof count === 'number' ? count * unitPrice : 0;
  const available = offer?.canAdmit && offer.surchargePerPerson === unitPrice;
  const deadline = Math.min(Date.parse(offer?.closesAt ?? ''), booked ? Date.parse(booked.holdUntil) : Infinity);
  const expired = useDeadline(deadline);
  const eligible = available && !expired &&
      typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= Math.min(65535, max) &&
      amount <= 4294967295 && confirmed;
  function send() {
    if (!eligible || Date.now() >= deadline || typeof count !== 'number') return;
    const common = { operationId, guestCount: count, guestConfirmed: true as const,
      expectedSurchargePerPerson: unitPrice, ...(tableAccess && table && { diningTableId: Number(table) }) };
    if (target.kind === 'booking') {
      if (!verifiedContact.trim()) return;
      submit({ kind: 'booking', body: { ...common, bookingCode: target.booking.bookingCode,
        expectedArrivedGuestCount: target.booking.arrivedGuestCount,
        bookingContact: { type: contactType, value: verifiedContact.trim() }, ...(name.trim() && { representativeName: name.trim() }) } });
    } else if (target.kind === 'batch') {
      submit({ kind: 'batch', attendanceId: target.attendance.attendanceId,
        body: { ...common, source, expectedArrivedGuestCount: target.attendance.arrivedGuestCount } });
    } else if (name.trim() && phone.trim()) {
      submit({ kind: 'direct', body: { ...common, source, contactName: name.trim(), phone: phone.trim(), newGuestsConfirmed: newGuests } });
    }
  }
  return <Modal opened onClose={close} centered title={t(title)}>
    <form onSubmit={event => { event.preventDefault(); send(); }}><Stack>
      {booked && <>
        <Text fw={600}>{booked.bookingCode} · {booked.contactName}</Text>
        <Text>{t('bookedCounts', { held: booked.heldGuestCount, arrived: booked.arrivedGuestCount })}</Text>
        <NativeSelect label={t('contactMethod')} value={contactType} onChange={event => {
          setContactType(event.currentTarget.value === 'EMAIL' ? 'EMAIL' : 'PHONE'); setVerifiedContact('');
        }} data={[...(booked.phone ? [{ value: 'PHONE', label: t('phone') }] : []),
          ...(booked.email ? [{ value: 'EMAIL', label: t('email') }] : [])]} />
        <TextInput required type={contactType === 'EMAIL' ? 'email' : 'tel'} label={t('verifyContact')}
          maxLength={contactType === 'EMAIL' ? 100 : 32} value={verifiedContact} onChange={e => setVerifiedContact(e.currentTarget.value)} />
        <TextInput label={t('representative')} maxLength={100} value={name} onChange={e => setName(e.currentTarget.value)} />
      </>}
      {target.kind !== 'booking' && <NativeSelect label={t('arrivalSource')} value={source}
        onChange={e => setSource(e.currentTarget.value === 'ALREADY_SEATED' ? 'ALREADY_SEATED' : 'WALK_IN')}
        data={(['WALK_IN', 'ALREADY_SEATED'] as const).map(value => ({ value, label: t('source.' + value) }))} />}
      {target.kind === 'direct' && <>
        <TextInput required label={t('name')} maxLength={100} value={name} onChange={e => setName(e.currentTarget.value)} />
        <TextInput required type="tel" label={t('phone')} minLength={7} maxLength={32} value={phone}
          onChange={e => { setPhone(e.currentTarget.value); setNewGuests(false); }} />
        <Checkbox label={t('newGuests')} checked={newGuests} onChange={e => setNewGuests(e.currentTarget.checked)} />
      </>}
      {target.kind === 'batch' && <Text>{target.attendance.contactName} · {t('arrivedCount', { count: target.attendance.arrivedGuestCount })}</Text>}
      <NumberInput required label={t('guestCount')} min={1} max={Math.min(max, 65535)} allowDecimal={false} clampBehavior="none"
        value={count} onChange={value => { setCount(value); setConfirmed(false); }} description={t('maximum', { count: max })} />
      {tableAccess && <TablePicker desk={desk} areaId={areaId} value={table} onChange={setTable} />}
      <Group justify="space-between"><Text>{t('price', { amount: money(unitPrice) })}</Text><Text fw={700}>{t('batchTotal', { amount: money(amount) })}</Text></Group>
      {amount > 4294967295 && <Alert color="error">{t('errors.EVENT_SURCHARGE_OUT_OF_RANGE')}</Alert>}
      {!available && <Alert color="error">{t('offerChanged')}</Alert>}
      <Checkbox required label={t('consent')} checked={confirmed} onChange={e => setConfirmed(e.currentTarget.checked)} />
      <Text size="sm">{t('handoffReference', { id: operationId })}</Text>
      <Button type="submit" disabled={!eligible}>{t('confirm')}</Button>
    </Stack></form>
  </Modal>;
}
