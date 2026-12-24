'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Checkbox, Group, Loader, Paper, Stack, Text, Textarea, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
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
import { amountOf, typedAmount, type AmountField } from '../shift-view';
import { AmountInput } from './amount-input';
import { LiveHandover } from './live-handover';
import { DrawerMovementForm } from './drawer-movement-form';

type CloseAttempt = { id: number; input: CloseLiveShiftInput };
type OpeningDraft = { previousShiftId: number | null; revision: string; amount: AmountField };

export function LiveShiftWorkspace({ actor }: { actor: ShiftActor }) {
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
  const [result, setResult] = useState<LiveCloseResult | null>(null);
  const [openedId, setOpenedId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [requiresReview, setRequiresReview] = useState(false);
  const [reviewed, setReviewed] = useState<{ id: number; revision: string; expectedCash: number } | null>(null);
  const [openUnknown, setOpenUnknown] = useState(false);
  const authorized = () => isCurrentSession(client, actor.id, generation, 'sales.manage');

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
        setCloseAttempt(null);
        setMessage(null);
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

  return <Stack p="lg">
    <Title order={2}>{t('pageTitle')}</Title>
    {message && <Alert role="status">{t(message)}</Alert>}
    {unavailable && <Alert role="alert">{t(forbidden ? 'live.forbidden' : 'apiErrors.generic')}
      {!forbidden && <Button ml="sm" onClick={() => void run(refresh)}>{t('retry')}</Button>}
    </Alert>}
    {!unavailable && (current.isPending || handover.isPending) && <Loader aria-label={t('loading')} />}
    {closeTarget !== null && !last && !forbidden &&
      <Alert role="status">{t('live.closeTargetUnknown', { id: closeTarget })}</Alert>}
    {last && !forbidden && <Paper withBorder p="md">
      <Title order={3}>{t('closed.title')} #{last.shift.id}</Title>
      <Text>{t('live.shiftKeeper')}: {evidence?.employee.fullName || '#' + last.shift.employeeId}</Text>
      <Text>{t('live.shiftCloser')}: {evidence?.closedByEmployee?.fullName ||
        (evidence?.closedByEmployeeId != null ? '#' + evidence.closedByEmployeeId : t('live.unknown'))}</Text>
      <Text>{t('live.opening')}: {money(last.shift.openingBalance)}</Text>
      <Text>{t('live.expected')}: {money(last.expectedCash)}</Text>
      <Text>{t('live.counted')}: {money(last.countedCash)}</Text>
      <Text>{t('live.difference')}: {money(last.difference)}</Text>
      {last.explanation && <Text>{last.explanation}</Text>}
      {last.handover && <LiveHandover work={last.handover} />}
    </Paper>}
    {!forbidden && openUnknown && <Button disabled={busy} onClick={() => void run(verifyOpen)}>{t('live.verify')}</Button>}
    {!forbidden && unresolvedClose && <Button disabled={busy} onClick={() => void run(() => close(unresolvedClose))}>
      {t('live.recoverClose', { id: unresolvedClose.id })}
    </Button>}
    {!unavailable && !data && current.isSuccess && preview && !preview.shiftOpen && preview.revision && !openUnknown && !unresolvedClose &&
      <Paper withBorder p="md"><Stack>
        <Title order={3}>{t('open.action')}</Title>
        <Text>{t('live.previousCash')}: {money(preview.previousCountedCash)}</Text>
        <LiveHandover work={preview.pendingHandover} />
        <AmountInput label={t('live.topUp')} value={topUp} disabled={busy}
          onChange={amount => {
            const revision = openingDraft?.revision ?? preview.revision;
            if (revision) setOpeningDraft({ previousShiftId, revision, amount });
          }} />
        {openingReviewNeeded && <Alert role="status">{t('live.openReviewChanged')}</Alert>}
        <Group>
          {openingReviewNeeded && <Button variant="default" disabled={busy} onClick={() => {
            if (preview.revision && openingDraft) setOpeningDraft({ ...openingDraft, revision: preview.revision });
          }}>{t('live.openReviewConfirm')}</Button>}
          <Button disabled={busy || openingReviewNeeded || openingCashAdjustment === null || openingCashAdjustment > 2_147_483_647}
            onClick={() => {
              const revision = openingDraft?.revision ?? preview.revision;
              if (revision && !openingReviewNeeded && openingCashAdjustment !== null) void run(() => open(revision, openingCashAdjustment));
            }}>{t('open.action')}</Button>
        </Group>
      </Stack></Paper>}
    {!unavailable && data && <Paper withBorder p="md"><Stack>
      <Title order={3}>{t('close.title')} #{data.shift.id}</Title>
      <Text>{t('live.opening')}: {money(data.shift.openingBalance)}</Text>
      <Text>{t('live.expected')}: {money(data.expectedCash)}</Text>
      <Text>{t('live.cashCollected')}: {money(data.cash.cashCollections.total)}</Text>
      <Text>{t('live.cashRefunded')}: {money(data.cash.cashRefunds.total)}</Text>
      <Text>{t('live.bankCollected')}: {money(data.cash.bankTransferCollections.total)}</Text>
      <Text>{t('live.cashIn')}: {money(data.cash.cashIn.total)} · {t('live.cashOut')}: {money(data.cash.cashOut.total)}</Text>
      <Title order={4}>{t('live.pending')}</Title>
      <LiveHandover work={data.pendingHandover} />
      {accepted && <><Title order={4}>{t('live.accepted')}</Title><LiveHandover work={accepted.work} /></>}
      <AmountInput label={t('live.counted')} value={count} disabled={busy || !!unresolvedClose}
        onChange={value => setDraft({ id: data.shift.id, count: value, explanation })} required />
      <Textarea label={t('live.explanation')} value={explanation} maxLength={255}
        disabled={busy || !!unresolvedClose}
        onChange={event => setDraft({ id: data.shift.id, count, explanation: event.currentTarget.value })} />
      {reviewChanged && reviewed && <Alert role="status">{t('close.totalsChanged', {
        from: money(reviewed.expectedCash), to: money(data.expectedCash),
      })}</Alert>}
      <Checkbox label={t('close.confirmBacklog')} checked={reviewCurrent} disabled={busy || !!unresolvedClose}
        onChange={event => setReviewed(event.currentTarget.checked
          ? { id: data.shift.id, revision: data.revision, expectedCash: data.expectedCash } : null)} />
      <Group><Button disabled={busy || !reviewCurrent || !!unresolvedClose || countedCash === null || countedCash > 4_294_967_295 ||
        (countedCash !== data.expectedCash && !explanation.trim())}
        onClick={() => {
          if (reviewCurrent && countedCash !== null) void run(() => close({ id: data.shift.id,
            input: { revision: data.revision, countedCash, explanation: explanation.trim() || undefined } }));
        }}>{t(requiresReview ? 'live.confirmUpdated' : 'live.closeAction')}</Button></Group>
    </Stack></Paper>}
    {!forbidden && <DrawerMovementForm actor={actor} shiftId={unavailable ? undefined : id}
      disabled={busy || !!unresolvedClose} onRecorded={refresh} />}
  </Stack>;
}
