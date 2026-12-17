'use client';

import { Button, Modal } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGuestAccess } from './guest-access';
import { BookingForm } from './booking-form';

export function OnlineBooking({ programId, eligible }: { programId: number; eligible: boolean }) {
  const { t } = useTranslation('bookings');
  const access = useGuestAccess();
  const [opened, setOpened] = useState(false);
  const [started, setStarted] = useState(false);
  return <>
    {(eligible || started) && <Button onClick={() => { setStarted(true); setOpened(true); }}>{t(started ? 'viewBooking' : 'book')}</Button>}
    <Modal opened={opened} keepMounted onClose={() => setOpened(false)} title={t('book')} centered size="lg">
      {started && <BookingForm programId={programId} available={eligible} mode={{
        staff: false, grant: access.replace,
        useEmail: email => { if (access.grant && access.grant.email !== email) access.replace(null); },
      }} />}
    </Modal>
  </>;
}
