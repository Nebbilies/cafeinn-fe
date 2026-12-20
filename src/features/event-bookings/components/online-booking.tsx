'use client';

import { Button, Modal } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGuestAccess } from './guest-access';
import { creationKey } from '../api/pending-attempt';
import { usePendingAttempt } from '../hooks/use-pending-attempt';
import { BookingForm } from './booking-form';
import classes from './event-bookings.module.css';

export function OnlineBooking({ programId, eligible }: { programId: number; eligible: boolean }) {
  const { t } = useTranslation('bookings');
  const attemptKey = creationKey(programId);
  const pending = usePendingAttempt(attemptKey);
  const access = useGuestAccess();
  const [opened, setOpened] = useState(false);
  const [started, setStarted] = useState(false);
  return <>
    {(eligible || started || pending) && <Button className={classes.primaryAction} onClick={() => { setStarted(true); setOpened(true); }}>
      {t(!started && pending ? 'checkBooking' : started ? 'viewBooking' : 'book')}
    </Button>}
    <Modal opened={opened} keepMounted onClose={() => setOpened(false)} title={t('book')} centered size="lg"
      closeButtonProps={{ 'aria-label': t('common:auth.closeDialog') }}>
      {started && <BookingForm attemptKey={attemptKey} programId={programId} available={eligible} visible={opened} mode={{
        staff: false, grant: access.replace,
        useEmail: email => { if (access.grant && access.grant.email !== email) access.replace(null); },
      }} />}
    </Modal>
  </>;
}
