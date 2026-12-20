import { useState } from 'react';
import { Alert, Button, Checkbox, Group, Modal, NativeSelect, NumberInput, Stack, Text, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { useDeadline } from '@/shared/hooks/use-deadline';
import type { StaffBooking } from '@/features/event-bookings';
import type { AdmissionContext, AdmissionRequest, Attendance, DirectSource } from '../api/admissions.api';
import type { Reception } from '../hooks/use-admissions';
import { TablePicker } from './table-picker';
import classes from './reception.module.css';

export type ArrivalTarget = { kind: 'booking'; booking: StaffBooking } | { kind: 'direct' } | { kind: 'batch'; attendance: Attendance };
export function ArrivalForm({ desk, target, unitPrice, offer, busy, rejection, updatePrice, close, submit }: {
  desk: Reception; target: ArrivalTarget; unitPrice: number; offer?: AdmissionContext;
  busy: boolean; rejection?: { code: string; maxGuestCount?: number };
  updatePrice: (amount: number) => void; close: () => void; submit: (request: AdmissionRequest) => void;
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
  const max = Math.min(booked ? booked.heldGuestCount : offer?.remaining ?? 0, rejection?.maxGuestCount ?? Infinity);
  const title = { booking: 'bookedArrival', batch: 'append', direct: 'newArrival' }[target.kind];
  const amount = typeof count === 'number' ? count * unitPrice : 0;
  const available = offer?.canAdmit && offer.surchargePerPerson === unitPrice;
  const deadline = Math.min(Date.parse(offer?.closesAt ?? ''), booked ? Date.parse(booked.holdUntil) : Infinity);
  const expired = useDeadline(deadline);
  const eligible = available && !expired && !busy &&
      typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= Math.min(65535, max) &&
      amount <= 4294967295 && confirmed;
  function send() {
    if (!eligible || Date.now() >= deadline || typeof count !== 'number') return;
    const common = { operationId, guestCount: count, guestConfirmed: true as const,
      expectedSurchargePerPerson: unitPrice, ...(table && { diningTableId: Number(table) }) };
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
  return <Modal opened onClose={close} centered title={t(title)} closeButtonProps={{ 'aria-label': t('close') }}>
    <form onSubmit={event => { event.preventDefault(); send(); }}>
      <fieldset className={classes.fields} disabled={busy}><Stack>
      {booked && <>
        <Stack gap={2}><Text fw={600}>{booked.contactName}</Text><Text size="sm" c="dimmed">{booked.bookingCode}</Text></Stack>
        <dl className={classes.facts}>
          <div><dt>{t('held')}</dt><dd>{booked.heldGuestCount}</dd></div>
          <div><dt>{t('arrived')}</dt><dd>{booked.arrivedGuestCount}</dd></div>
        </dl>
        <NativeSelect label={t('contactMethod')} value={contactType} onChange={event => {
          setContactType(event.currentTarget.value === 'EMAIL' ? 'EMAIL' : 'PHONE'); setVerifiedContact('');
        }} data={[...(booked.phone ? [{ value: 'PHONE', label: t('phone') }] : []),
          ...(booked.email ? [{ value: 'EMAIL', label: t('email') }] : [])]} />
        <TextInput required type={contactType === 'EMAIL' ? 'email' : 'tel'} label={t('verifyContact')}
          error={rejection?.code === 'BOOKING_CONTACT_MISMATCH' && t('errors.BOOKING_CONTACT_MISMATCH')}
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
      {target.kind === 'batch' && <Stack gap={2}>
        <Text fw={600}>{target.attendance.contactName}</Text>
        <Text size="sm" c="dimmed">{t('arrivedCount', { count: target.attendance.arrivedGuestCount })}</Text>
      </Stack>}
      <NumberInput required label={t('guestCount')} min={1} max={Math.min(max, 65535)} allowDecimal={false} clampBehavior="none"
        value={count} onChange={value => { setCount(value); setConfirmed(false); }} description={t('maximum', { count: max })} />
      <TablePicker desk={desk} value={table} onChange={setTable} />
      <dl className={classes.facts + ' ' + classes.amounts}>
        <div><dt>{t('unitPrice')}</dt><dd>{money(unitPrice)}</dd></div>
        <div><dt>{t('batchCharge')}</dt><dd><strong>{money(amount)}</strong></dd></div>
      </dl>
      {amount > 4294967295 && <Alert color="error">{t('errors.EVENT_SURCHARGE_OUT_OF_RANGE')}</Alert>}
      {offer?.canAdmit && offer.surchargePerPerson !== unitPrice && <Alert color="warning" role="alert">
        <Group justify="space-between">
          <Text>{t('updatedPrice', { amount: money(offer.surchargePerPerson) })}</Text>
          <Button type="button" variant="light" onClick={() => { updatePrice(offer.surchargePerPerson); setConfirmed(false); }}>{t('acceptPrice')}</Button>
        </Group>
      </Alert>}
      {(!offer?.canAdmit || expired) && <Alert color="warning" role="alert">{t('offerUnavailable')}</Alert>}
      {rejection && rejection.code !== 'BOOKING_CONTACT_MISMATCH' && <Alert color="error" role="alert">
        {t(['errors.' + rejection.code, 'bookings:errors.' + rejection.code, 'writeError'])}
      </Alert>}
      <Checkbox required label={t('consent')} checked={confirmed} onChange={e => setConfirmed(e.currentTarget.checked)} />
      <Text size="sm" c="dimmed" className={classes.reference}>{t('handoffReference', { id: operationId })}</Text>
      <Button className={classes.primaryAction} type="submit" disabled={!eligible} loading={busy}>{t('confirm')}</Button>
    </Stack></fieldset></form>
  </Modal>;
}
