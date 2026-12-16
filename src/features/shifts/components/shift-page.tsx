'use client';

import { useState } from 'react';
import { Button, Group, Loader, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { currentShiftQueryOptions } from '@/features/orders';
import { PortalPageHeader } from '@/features/portal';
import { FeedbackToast, type FeedbackMessage } from '@/shared/ui/feedback-toast';
import { useLatestClosedShift } from '../hooks/use-latest-closed-shift';
import { formatShiftTime } from '../shift-view';
import classes from './shifts.module.css';
import { CloseShiftForm } from './close-shift-form';
import { ClosedShiftSummary } from './closed-shift-summary';
import { OpenShiftDialog } from './open-shift-dialog';

/** `/portal/shifts`: BH11 while a shift is open, otherwise the latest closed shift (BH12) with BH01. */
export function ShiftPage() {
  const { t } = useTranslation('shifts');
  const current = useQuery(currentShiftQueryOptions());
  const [opening, setOpening] = useState(false);
  const [toast, setToast] = useState<FeedbackMessage | null>(null);
  const closeToast = () => setToast(null);
  const show = (text: string) => setToast((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
  const shift = current.data?.shift;
  // Any answer that a shift is open ends BH01, also one opened by someone else (S4).
  if (shift && opening) setOpening(false);

  const content = () => {
    if (shift) {
      return (
        <div className={classes.closePage}>
          <PortalPageHeader title={t('close.title')} context={<ShiftContext code={shift.code} name={shift.employeeName} at={shift.openedAt} />} />
          <CloseShiftForm key={shift.id} shiftId={shift.id} onClosed={(closed) => show(t('closed.done', { code: closed.code }))} onMessage={show} />
        </div>
      );
    }
    if (shift === null) return <NoOpenShift onOpenShift={() => setOpening(true)} />;
    return <PageState error={current.isError} onRetry={() => current.refetch()} />;
  };

  return (
    <>
      {content()}
      <OpenShiftDialog
        opened={opening && shift === null}
        onClose={() => setOpening(false)}
        onOpened={(opened) => { setOpening(false); show(t('open.done', { code: opened.code })); }}
        onAlreadyOpen={(other) => {
          setOpening(false);
          show(t('open.alreadyOpen', { code: other.code, name: other.employeeName, time: formatShiftTime(other.openedAt) }));
        }}
      />
      <FeedbackToast message={toast} onClose={closeToast} />
    </>
  );
}

function NoOpenShift({ onOpenShift }: { onOpenShift: () => void }) {
  const { t } = useTranslation('shifts');
  const latest = useLatestClosedShift();
  if (!latest.data) return <PageState error={latest.isError} onRetry={() => latest.refetch()} />;
  const { shift } = latest.data;
  if (!shift) {
    return (
      <>
        <PortalPageHeader title={t('pageTitle')} />
        <Stack p="xl" gap="sm" align="flex-start">
          <Text size="sm">{t('empty')}</Text>
          <Button size="sm" onClick={onOpenShift}>{t('open.action')}</Button>
        </Stack>
      </>
    );
  }
  return (
    <>
      <PortalPageHeader title={t('closed.title')} context={<ShiftContext code={shift.code} name={shift.employeeName} at={shift.closedAt} closed />} />
      <ClosedShiftSummary shift={shift} onOpenShift={onOpenShift} />
    </>
  );
}

function ShiftContext({ code, name, at, closed = false }: { code: string; name: string; at: string; closed?: boolean }) {
  const { t } = useTranslation('shifts');
  return (
    <span className={classes.shiftContext}>
      <strong>{code}</strong>
      <span>{t('identity.openedBy', { name })}</span>
      <span>{t(closed ? 'identity.closedAt' : 'identity.openedAt', { time: formatShiftTime(at) })}</span>
    </span>
  );
}

function PageState({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  const { t } = useTranslation('shifts');
  return (
    <>
      <PortalPageHeader title={t('pageTitle')} />
      {error ? (
        <Stack p="xl" gap="sm" align="flex-start" role="alert">
          <Text size="sm">{t('apiErrors.generic')}</Text>
          <Button variant="default" size="sm" onClick={onRetry}>{t('retry')}</Button>
        </Stack>
      ) : <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>}
    </>
  );
}
