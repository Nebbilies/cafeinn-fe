'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Checkbox, Group, Loader, Paper, Stack, Text, Textarea, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { PortalPageHeader } from '@/features/portal';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { isCurrentSession } from '../../auth/api/session-scope';
import { ApiError } from '../../../shared/api/api-error';
import { useFormatMoney } from '../../../shared/hooks/use-format-money';
import { useSingleFlightState } from '../../../shared/hooks/use-single-flight';
import { liveCurrentShiftOptions } from '../api/current-shift-live.api';
import { closeLiveShift, openLiveShift, readHandoverPreview } from '../api/shifts-live.api';
import { acceptedFor, closeEvidence, readPreviewChange } from '../live-shift-result';
import { currentShiftOutput, type CloseLiveShiftInput, type LiveCloseResult } from '../schemas/shift-live.schema';
import { readCloseTarget, rememberCloseTarget } from '../close-recovery';
import { shiftKeys } from '../shift-keys';
import { ShiftDispatchBlocked, shiftWriteOptions, type ShiftActor } from '../shift-write';
import { amountOf, cashDifference, openingCash, signedMoney, typedAmount, type AmountField } from '../shift-view';
import { AmountInput } from './amount-input';
import { LiveHandover } from './live-handover';
import type { ShiftReturn } from '../shift-navigation';
import { DrawerMovementForm } from './drawer-movement-form';
import { CashRow } from './cash-rows';
import { LiveCashRows } from './live-cash-rows';
import { LiveClosedShift } from './live-closed-shift';
import classes from './live-shifts.module.css';
import cashClasses from './shifts.module.css';

type CloseAttempt = { id: number; input: CloseLiveShiftInput };
type OpeningDraft = { previousShiftId: number | null; revision: string; amount: AmountField };
type ClosedResult = LiveCloseResult | NonNullable<ReturnType<typeof closeEvidence>>;

export function LiveShiftWorkspace({ actor, returnTo }: { actor: ShiftActor; returnTo?: ShiftReturn }) {
  const { t } = useTranslation('shifts');
  const money = useFormatMoney();
  const client = useQueryClient();
  const generation = actor.sessionGeneration;
  const currentKey = shiftKeys.current(generation);
  const previewKey = shiftKeys.handover(generation);
  const current = useQuery({ ...liveCurrentShiftOptions(generation), select: value => value && currentShiftOutput.parse(value) });
  const handover = useQuery({ queryKey: previewKey, queryFn: ({ signal }) => readHandoverPreview(signal) });
  const opening = useMutation(shiftWriteOptions(client, actor, openLiveShift));
  const closing = useMutation(shiftWriteOptions(client, actor, ({ id, input }: CloseAttempt) => {
    saveCloseTarget(id);
    return closeLiveShift(id, input);
  }));
  const { busy, run } = useSingleFlightState();
  const [openingDraft, setOpeningDraft] = useState<OpeningDraft | null>(null);
  const [draft, setDraft] = useState({ id: 0, count: typedAmount(''), explanation: '' });
  const [closeAttempt, setCloseAttempt] = useState<CloseAttempt | null>(null);
  const [closeTarget, setCloseTarget] = useState(() => readCloseTarget(actor));
  const [result, setResult] = useState<ClosedResult | null>(null);
  const [openedId, setOpenedId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [requiresReview, setRequiresReview] = useState(false);
  const [reviewed, setReviewed] = useState<{ id: number; revision: string; expectedCash: number } | null>(null);
  const [openUnknown, setOpenUnknown] = useState(false);
  const scrollRegion = useRef<HTMLDivElement>(null);
  const authorized = () => isCurrentSession(client, actor.id, generation, 'sales.manage');

  function showShiftState() {
    scrollRegion.current?.scrollTo({ top: 0 });
    scrollRegion.current?.focus({ preventScroll: true });
  }

  function saveCloseTarget(id: number | null) {
    setCloseTarget(id);
    rememberCloseTarget(actor, id);
  }

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: shiftKeys.live(generation), refetchType: 'none' });
    return Promise.all([current.refetch(), handover.refetch()]);
  };

  async function verifyOpen() {
    const [fresh, preview] = await refresh();
    if (!authorized() || !fresh.isSuccess || !preview.isSuccess) return;
    setOpenedId(fresh.data?.shift.id ?? null);
    if (fresh.data) setOpeningDraft(null);
    setOpenUnknown(false);
    setMessage(fresh.data ? 'live.openFound' : 'live.review');
    if (fresh.data) showShiftState();
  }

  async function open(revision: string, amount: number) {
    if (!authorized()) return;
    setMessage(null);
    try {
      const opened = await opening.mutateAsync({ revision, openingCashAdjustment: amount });
      if (!authorized()) return;
      setOpenedId(opened.id);
      setOpeningDraft(null);
      setMessage('live.opened');
      await refresh();
      if (authorized()) showShiftState();
    } catch (error) {
      if (!authorized()) return;
      if (error instanceof ShiftDispatchBlocked) {
        setMessage(error.reason === 'offline' ? 'live.offlineWrite' : 'live.forbidden');
        return;
      }
      const change = readPreviewChange(error);
      if (change?.operation === 'OPEN') {
        await refresh();
        if (!authorized()) return;
        setMessage('live.review');
      } else if (error instanceof ApiError && error.code === 'SHIFT_ALREADY_OPEN') {
        await verifyOpen();
      } else if (error instanceof ApiError && error.status < 500) {
        await refresh();
        if (authorized()) setMessage('live.writeFailed');
      } else {
        setOpenUnknown(true);
        setMessage('live.openUnknown');
        await verifyOpen();
      }
    }
  }

  async function close(attempt: CloseAttempt) {
    if (!authorized()) return;
    setMessage(null);
    try {
      const closed = await closing.mutateAsync(attempt);
      if (!authorized()) return;
      setResult(closed);
      setCloseAttempt(null);
      setRequiresReview(false);
      setReviewed(null);
      setOpenedId(null);
      await refresh();
      if (authorized()) showShiftState();
    } catch (error) {
      if (!authorized()) return;
      if (error instanceof ShiftDispatchBlocked) {
        setMessage(error.reason === 'offline' ? 'live.offlineWrite' : 'live.forbidden');
        return;
      }
      const change = readPreviewChange(error);
      if (change?.operation === 'CLOSE' && change.preview.shift.id === attempt.id) {
        await client.cancelQueries({ queryKey: currentKey });
        if (!authorized()) return;
        client.setQueryData(currentKey, change.preview);
        saveCloseTarget(closeTarget);
        setCloseAttempt(null);
        setRequiresReview(true);
        setMessage('live.review');
        return;
      }
      if (error instanceof ApiError && error.status < 500 &&
        ![401, 403, 408, 429].includes(error.status) && error.code !== 'SHIFT_ALREADY_CLOSED') {
        saveCloseTarget(closeTarget);
        setCloseAttempt(null);
        setMessage('live.writeFailed');
        await refresh();
        return;
      }
      setCloseAttempt(attempt);
      const [, fresh] = await refresh();
      if (!authorized()) return;
      const verified = closeEvidence(fresh.isSuccess ? fresh.data : undefined, attempt.id);
      if (verified) {
        setResult(verified);
        setCloseAttempt(null);
        setMessage(null);
        showShiftState();
      }
    }
  }

  const data = current.data;
  const preview = handover.data;
  const id = data?.shift.id;
  const reviewChanged = !!data && reviewed !== null && reviewed.id === id && reviewed.revision !== data.revision;
  const reviewCurrent = !!data && reviewed !== null && reviewed.id === id && reviewed.revision === data.revision;
  const count = draft.id === id ? draft.count : typedAmount('');
  const explanation = draft.id === id ? draft.explanation : '';
  const countedCash = amountOf(count);
  const previousShiftId = preview?.previousClosedShift?.id ?? null;
  if (openingDraft && (data || (preview && openingDraft.previousShiftId !== previousShiftId))) {
    setOpeningDraft(null);
  }
  const topUp = openingDraft?.previousShiftId === previousShiftId ? openingDraft.amount : typedAmount('0');
  const openingCashAdjustment = amountOf(topUp);
  const openingReviewNeeded = openingDraft?.previousShiftId === previousShiftId &&
    openingDraft.revision !== preview?.revision;
  const accepted = openedId !== null && openedId !== id ? null : acceptedFor(preview, id);
  const resultId = closeTarget ?? (!data ? preview?.previousClosedShift?.id : undefined);
  const evidence = resultId === undefined || !handover.isSuccess ? null : closeEvidence(preview, resultId);
  const last = result?.shift.id === resultId ? result : evidence;
  const unresolvedClose = closeAttempt && !evidence ? closeAttempt : null;
  const unavailable = current.isError || handover.isError;
  const forbidden = [current.error, handover.error].some(error => error instanceof ApiError && [401, 403].includes(error.status));

  const difference = data ? cashDifference(data.expectedCash, countedCash) : null;
  const explanationRequired = difference !== null && difference !== 0;
  const openingTotal = preview ? openingCash(preview.previousCountedCash, openingCashAdjustment) : null;
  const returnLabel = returnTo?.kind === 'payment' ? 'live.backToPayment'
    : returnTo?.kind === 'rental' ? 'live.backToRental' : 'live.backToSales';

  return (
    <div className={classes.page}>
      <PortalPageHeader title={t('pageTitle')} />
      <div ref={scrollRegion} className={classes.scroll} role="region" aria-label={t('pageTitle')} tabIndex={0}>
        <div className={classes.content}>
          {message && <Alert role="status" color={data && openedId === id ? 'success' : 'info'} icon={<CafeIcon name="info" />}>{t(message)}</Alert>}
          {unavailable && <Alert role="alert" color={forbidden ? 'error' : 'warning'} icon={<CafeIcon name="info" />}>
            {t(forbidden ? 'live.forbidden' : 'apiErrors.generic')}
            {!forbidden && <Button ml="sm" onClick={() => void run(refresh)}>{t('retry')}</Button>}
          </Alert>}
          {!unavailable && (current.isPending || handover.isPending) && <Loader aria-label={t('loading')} />}
          {closeTarget !== null && !last && !forbidden &&
            <Alert color="warning" role="status">{t('live.closeTargetUnknown', { id: closeTarget })}</Alert>}
          {!forbidden && openUnknown && <Group><Button disabled={busy} onClick={() => void run(verifyOpen)}>{t('live.verify')}</Button></Group>}
          {!forbidden && unresolvedClose && <Group><Button disabled={busy} onClick={() => void run(() => close(unresolvedClose))}>
            {t('live.recoverClose', { id: unresolvedClose.id })}
          </Button></Group>}
          {!unavailable && data && current.isSuccess && returnTo && (
            <Group><Button component={Link} href={returnTo.href} variant="default" className={classes.cta}
              leftSection={<CafeIcon name="chevron-left" />}>{t(returnLabel)}</Button></Group>
          )}
          {last && !forbidden && <LiveClosedShift result={last} evidence={evidence}
            compact={Boolean(data || (returnTo && result?.shift.id !== last.shift.id))}
            fetching={handover.isFetching} onRetry={() => void run(refresh)} />}

          {!unavailable && !data && current.isSuccess && preview && !preview.shiftOpen && preview.revision && !openUnknown && !unresolvedClose &&
            <div className={classes.workspace}>
              <Paper withBorder className={`${classes.panel} ${classes.money}`}>
                <Stack gap="sm">
                  <Title order={2} size="h3">{t('open.action')}</Title>
                  <dl className={cashClasses.rows}>
                    <CashRow label={t('live.previousCash')}>{money(preview.previousCountedCash)}</CashRow>
                  </dl>
                  <AmountInput label={t('live.topUp')} value={topUp} disabled={busy}
                    onChange={amount => {
                      const revision = openingDraft?.revision ?? preview.revision;
                      if (revision) setOpeningDraft({ previousShiftId, revision, amount });
                    }} />
                  {openingTotal !== null && <dl className={cashClasses.cashFocus} aria-live="polite">
                    <CashRow label={t('live.opening')} strong>{money(openingTotal)}</CashRow>
                  </dl>}
                </Stack>
              </Paper>
              <Paper withBorder className={`${classes.panel} ${classes.handover}`}>
                <Title order={3} size="h5" mb="xs">{t('open.backlog')}</Title>
                <LiveHandover work={preview.pendingHandover} />
              </Paper>
              <Stack gap="sm" className={classes.actions}>
                {openingReviewNeeded && <Alert color="warning" role="status">{t('live.openReviewChanged')}</Alert>}
                <Group>
                  {openingReviewNeeded && <Button variant="default" disabled={busy} className={classes.cta} onClick={() => {
                    if (preview.revision && openingDraft) setOpeningDraft({ ...openingDraft, revision: preview.revision });
                  }}>{t('live.openReviewConfirm')}</Button>}
                  <Button disabled={busy || openingReviewNeeded || openingCashAdjustment === null || openingCashAdjustment > 2_147_483_647}
                    className={classes.cta} onClick={() => {
                      const revision = openingDraft?.revision ?? preview.revision;
                      if (revision && !openingReviewNeeded && openingCashAdjustment !== null) void run(() => open(revision, openingCashAdjustment));
                    }}>{t('open.action')}</Button>
                </Group>
              </Stack>
            </div>}

          {!forbidden && (
            <div className={data && !unavailable ? classes.workspace : classes.optional}>
              {!unavailable && data && <>
                <Paper withBorder className={`${classes.panel} ${classes.money}`}>
                  <Stack gap="sm">
                    <div className={classes.panelHeading}>
                      <Title order={2} size="h3">{t('close.title')} #{data.shift.id}</Title>
                      <Badge color="success" classNames={{ root: classes.badge, label: classes.badgeLabel }}>{t('live.activeShift')}</Badge>
                    </div>
                    <dl className={cashClasses.cashFocus}>
                      <CashRow label={t('live.expected')} strong>{money(data.expectedCash)}</CashRow>
                    </dl>
                    <LiveCashRows opening={data.shift.openingBalance} cash={data.cash} />
                  </Stack>
                </Paper>
                <Paper withBorder className={`${classes.panel} ${classes.handover}`}>
                  <Title order={3} size="h5" mb="xs">{t('live.pending')}</Title>
                  <LiveHandover work={data.pendingHandover} />
                  {accepted && (
                    <details className={classes.history}>
                      <summary className={classes.historySummary}>
                        <CafeIcon name="receipt" />
                        <Text component="span" fw={600} size="sm">{t('live.accepted')}</Text>
                        <span className={classes.chevron}><CafeIcon name="chevron-down" /></span>
                      </summary>
                      <LiveHandover work={accepted.work} />
                    </details>
                  )}
                </Paper>
                <Paper withBorder className={`${classes.panel} ${classes.actions}`}>
                  <Stack gap="sm">
                    <Title order={3} size="h5">{t('close.cashTitle')}</Title>
                    <AmountInput label={t('live.counted')} value={count} disabled={busy || !!unresolvedClose}
                      onChange={value => setDraft({ id: data.shift.id, count: value, explanation })} required />
                    {difference !== null && (
                      <dl className={cashClasses.rows} aria-live="polite">
                        <CashRow label={t('live.difference')}>
                          <span className={classes.difference} data-shortfall={difference < 0 || undefined}
                            data-surplus={difference > 0 || undefined} data-balanced={difference === 0 || undefined}>
                            {signedMoney(difference, money)}
                          </span>
                        </CashRow>
                      </dl>
                    )}
                    <Textarea label={t('live.explanation')} value={explanation} maxLength={255}
                      required={explanationRequired} disabled={busy || !!unresolvedClose}
                      error={explanationRequired && !explanation.trim() ? t('difference.required') : undefined}
                      onChange={event => setDraft({ id: data.shift.id, count, explanation: event.currentTarget.value })} />
                    {reviewChanged && reviewed && <Alert color="warning" role="status">{t('close.totalsChanged', {
                      from: money(reviewed.expectedCash), to: money(data.expectedCash),
                    })}</Alert>}
                    <Checkbox size="md" label={t('close.confirmBacklog')} checked={reviewCurrent} disabled={busy || !!unresolvedClose}
                      onChange={event => setReviewed(event.currentTarget.checked
                        ? { id: data.shift.id, revision: data.revision, expectedCash: data.expectedCash } : null)} />
                    <Group><Button className={classes.cta} disabled={busy || !reviewCurrent || !!unresolvedClose || countedCash === null ||
                      countedCash > 4_294_967_295 || (explanationRequired && !explanation.trim())}
                      onClick={() => {
                        if (reviewCurrent && countedCash !== null) void run(() => close({ id: data.shift.id,
                          input: { revision: data.revision, countedCash, explanation: explanation.trim() || undefined } }));
                      }}>{t(requiresReview ? 'live.confirmUpdated' : 'live.closeAction')}</Button></Group>
                  </Stack>
                </Paper>
              </>}
              {!forbidden && <DrawerMovementForm actor={actor} shiftId={unavailable ? undefined : id}
                disabled={busy || !!unresolvedClose} onRecorded={refresh} layoutClass={data && !unavailable ? classes.drawer : undefined} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
