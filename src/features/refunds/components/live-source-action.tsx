'use client';

import { Alert, Anchor, Button, Group, Modal, NumberInput, Stack, TextInput } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { cancelLiveItem, createLiveAdjustment } from '../api/refunds-live.api';
import { z } from 'zod';
import { liveRefundKey, useLiveRefundWrite } from '../hooks/use-live-refund-write';
import classes from './live-finance.module.css';

type Action =
  | { kind: 'item'; orderId: number; itemId: number; remaining: number }
  | { kind: 'adjustment'; source: { roomRentalId: number } | { eventSurchargeId: number }; due: number; label: string };

const attemptSchema = z.object({ key: z.uuid(), amount: z.int().positive(), reason: z.string().min(1).max(255) });

function operationKey(action: Action) {
  return action.kind === 'item' ? `${action.orderId}:${action.itemId}`
    : 'roomRentalId' in action.source ? `rental:${action.source.roomRentalId}` : `surcharge:${action.source.eventSurchargeId}`;
}

function savedAttempt(storageKey: string, raw: string | null) {
  if (!raw) return null;
  try {
    const stored = attemptSchema.safeParse(JSON.parse(raw));
    if (stored.success) return stored.data;
  } catch { /* Legacy markers contain only a key. */ }
  try {
    const previous = attemptSchema.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'));
    return previous.success && previous.data.key === raw ? previous.data : null;
  } catch { return null; }
}

export function LiveSourceAction({ action }: { action: Action }) {
  const actor = useQuery(sessionQuery).data;
  const permission = action.kind === 'adjustment' ? 'refunds.request' : 'sales.manage';
  if (!actor?.permissions.includes(permission)) return null;
  const source = operationKey(action);
  const storageKey = `cafeinn.live-refund.${actor.sessionId ?? actor.loginMarker ?? actor.sessionGeneration}.${action.kind}.${source}`;
  return <SourceAction key={`${actor.sessionGeneration}:${storageKey}`} action={action} storageKey={storageKey} permission={permission} />;
}

function SourceAction({ action, storageKey, permission }: { action: Action; storageKey: string; permission: string }) {
  const { t } = useTranslation('refunds');
  const { actor, busy, run, current } = useLiveRefundWrite();
  const client = useQueryClient();
  const [reviewedAttempt, setReviewedAttempt] = useState<{ marker: string; payload: z.infer<typeof attemptSchema> }>();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState<number | string>(1);
  const [outcome, setOutcome] = useState<'done' | 'unknown' | 'refused'>();
  const [requests, setRequests] = useState<number[]>([]);
  const actionName = action.kind === 'item' ? 'cancelItem' : 'newAdjustment';
  const max = action.kind === 'item' ? action.remaining : action.due;

  function readMarker() {
    try { return localStorage.getItem(storageKey); }
    catch { return 'unavailable'; }
  }

  function displayRecovery(raw: string | null) {
    const stored = savedAttempt(storageKey, raw);
    setReviewedAttempt(raw && stored ? { marker: raw, payload: stored } : undefined);
    setOutcome(raw ? 'unknown' : undefined);
    setAmount(stored?.amount ?? 1);
    setReason(stored?.reason ?? '');
  }

  function openAction() {
    displayRecovery(readMarker());
    setRequests([]);
    setOpen(true);
  }

  const allowed = typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0 && amount <= max && reason.trim() !== '';
  const frozen = outcome === 'unknown';
  async function submit() {
    if (!actor || busy || outcome === 'done' || (frozen ? !reviewedAttempt : !allowed)) return;
    try {
      const result = await run(permission, (stillAllowed) => {
        async function dispatch() {
          if (!stillAllowed()) return;
          const raw = readMarker();
          const previous = savedAttempt(storageKey, raw);
          if (Boolean(raw) !== frozen || (raw && (!previous || raw !== reviewedAttempt?.marker
            || previous.key !== reviewedAttempt.payload.key || previous.amount !== reviewedAttempt.payload.amount
            || previous.reason !== reviewedAttempt.payload.reason))) {
            displayRecovery(raw);
            return;
          }
          const payload = previous ?? { key: crypto.randomUUID(), amount: Number(amount), reason: reason.trim() };
          const record = JSON.stringify(payload);
          localStorage.setItem(storageKey, record);
          setReviewedAttempt({ marker: record, payload });
          try {
            const cancellation = action.kind === 'item'
              ? await cancelLiveItem(action.orderId, action.itemId, payload.amount, payload.reason, payload.key)
              : undefined;
            if (action.kind === 'adjustment') await createLiveAdjustment(action.source, payload.amount, payload.reason, payload.key);
            if (stillAllowed() && localStorage.getItem(storageKey) === record) localStorage.removeItem(storageKey);
            return { cancellation };
          } catch (error) {
            if (!previous && stillAllowed() && error instanceof ApiError && error.status >= 400 && error.status < 500
              && localStorage.getItem(storageKey) === record) localStorage.removeItem(storageKey);
            throw error;
          }
        }
        return navigator.locks
          ? navigator.locks.request(storageKey, { ifAvailable: true }, (lock) => lock ? dispatch() : undefined)
          : dispatch();
      });
      if (!result || !current(permission)) return;
      if (result.cancellation) {
        for (const request of result.cancellation.refundRequests) {
          client.setQueryData([...liveRefundKey(actor.sessionGeneration), 'cancellation', request.id], result.cancellation);
        }
        setRequests(result.cancellation.refundRequests.map((request) => request.id));
      }
      setReviewedAttempt(undefined);
      setOutcome('done');
    } catch {
      if (!current(permission)) return;
      const raw = readMarker();
      if (raw) displayRecovery(raw);
      else {
        setReviewedAttempt(undefined);
        setOutcome('refused');
      }
    }
  }
  const recoverable = Boolean(readMarker());
  if (max < 1 && !recoverable && !open) return null;
  return <>
    <Button variant="subtle" color={action.kind === 'adjustment' ? undefined : 'error'} disabled={max < 1 && !recoverable}
      className={classes.cta} leftSection={<CafeIcon name={action.kind === 'adjustment' ? 'pencil' : 'trash'} />} onClick={openAction}>
      {t(recoverable ? 'live.retrySame' : `live.${actionName}`)}{action.kind === 'adjustment' ? ` (${action.label})` : ''}
    </Button>
    <Modal opened={open} onClose={() => { if (!busy) setOpen(false); }} title={t(`live.${actionName}`)}
      withCloseButton={!busy} closeOnClickOutside={!busy} closeOnEscape={!busy}
      classNames={{ content: classes.modal, body: classes.modalBody }}>
      <Stack>
        {action.kind === 'adjustment' && <dl className={classes.facts}>
          <div><dt>{t('detail.source')}</dt><dd>{action.label}</dd></div>
        </dl>}
        {outcome && <Alert role="status" color={outcome === 'done' ? 'success' : outcome === 'unknown' ? 'warning' : 'error'}
          icon={<CafeIcon name="info" />}>{t(`live.${outcome}`)}</Alert>}
        {requests.length > 0 && <Group>{requests.map((id) =>
          <Anchor key={id} component={Link} href={`/portal/sales/refunds?request=${id}`}>{t('live.request')} #{id}</Anchor>)}</Group>}
        {outcome !== 'done' && <>
          <NumberInput allowDecimal={false} min={1} max={frozen ? undefined : max} value={amount}
            disabled={frozen || busy} onChange={setAmount} label={t(action.kind === 'item' ? 'live.quantity' : 'live.amount')} />
          <TextInput maxLength={255} value={reason} disabled={frozen || busy} onChange={(event) => setReason(event.currentTarget.value)}
            label={t('live.reason')} />
          <Button className={classes.cta} loading={busy} disabled={(!allowed && !frozen) || (frozen && !reviewedAttempt)} onClick={() => void submit()}>
            {t(frozen ? 'live.retrySame' : `live.${actionName}`)}
          </Button>
        </>}
      </Stack>
    </Modal>
  </>;
}
