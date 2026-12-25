'use client';

import { Alert, Anchor, Button, Group, Modal, NumberInput, Stack, TextInput } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { cancelLiveItem, cancelLiveOrder, createLiveAdjustment } from '../api/refunds-live.api';
import { z } from 'zod';
import { liveRefundKey, useLiveRefundWrite } from '../hooks/use-live-refund-write';

type Action =
  | { kind: 'order'; orderId: number }
  | { kind: 'item'; orderId: number; itemId: number; remaining: number }
  | { kind: 'adjustment'; source: { roomRentalId: number } | { eventSurchargeId: number }; due: number; label: string };

const attemptSchema = z.object({ key: z.uuid(), amount: z.int().positive(), reason: z.string().min(1).max(255) });

export function LiveSourceAction({ action }: { action: Action }) {
  const { t } = useTranslation('refunds');
  const { actor, busy, run } = useLiveRefundWrite();
  const client = useQueryClient();
  const [hasAttempt, setHasAttempt] = useState(false);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState<number | string>(1);
  const [outcome, setOutcome] = useState<'done' | 'unknown' | 'refused'>();
  const [requests, setRequests] = useState<number[]>([]);
  const attempt = useRef<{ key: string; amount: number; reason: string } | null>(null);
  const actionName = action.kind === 'order' ? 'cancelOrder' : action.kind === 'item' ? 'cancelItem' : 'newAdjustment';
  const permission = action.kind === 'adjustment' ? 'refunds.request' : 'sales.manage';
  if (!actor?.permissions.includes(permission)) return null;
  const max = action.kind === 'item' ? action.remaining : action.kind === 'adjustment' ? action.due : 1;
  const source = action.kind === 'adjustment'
    ? 'roomRentalId' in action.source ? `rental:${action.source.roomRentalId}` : `surcharge:${action.source.eventSurchargeId}`
    : action.kind === 'item' ? `${action.orderId}:${action.itemId}` : String(action.orderId);
  const storageKey = `cafeinn.live-refund.${actor.sessionId ?? actor.loginMarker ?? actor.sessionGeneration}.${action.kind}.${source}`;

  function openAction() {
    if (outcome === 'done' || outcome === 'refused') {
      attempt.current = null;
      setHasAttempt(false);
      setOutcome(undefined);
      setAmount(1);
      setReason('');
      setRequests([]);
    }
    try {
      const stored = attemptSchema.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'));
      if (stored.success) {
        attempt.current = stored.data;
        setHasAttempt(true);
        setAmount(stored.data.amount);
        setReason(stored.data.reason);
        setOutcome('unknown');
      } else if (localStorage.getItem(storageKey)) setOutcome('unknown');
    } catch { /* Dispatch also checks storage before writing. */ }
    setOpen(true);
  }

  const allowed = typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0 && amount <= max && reason.trim() !== '';
  const frozen = outcome === 'unknown';
  async function submit() {
    if (!actor || (!allowed && !attempt.current) || busy || outcome === 'done'
      || (frozen && (action.kind === 'order' || !attempt.current))) return;
    const payload = attempt.current ?? { key: crypto.randomUUID(), amount: Number(amount), reason: reason.trim() };
    attempt.current = payload;
    setHasAttempt(true);
    async function perform<T>(stillAllowed: () => boolean, write: () => Promise<T>) {
      const dispatch = async () => {
        if (!stillAllowed()) throw new Error('Session changed');
        const previous = localStorage.getItem(storageKey);
        if (previous && previous !== payload.key) throw new Error('A previous result must be verified');
        sessionStorage.setItem(storageKey, JSON.stringify(payload));
        localStorage.setItem(storageKey, payload.key);
        try {
          const result = await write();
          return result;
        } catch (error) {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500 && !previous) {
            sessionStorage.removeItem(storageKey);
            localStorage.removeItem(storageKey);
          }
          throw error;
        }
      };
      return navigator.locks
        ? navigator.locks.request(storageKey, { ifAvailable: true }, (lock) => {
          if (!lock) throw new Error('Operation in progress');
          return dispatch();
        })
        : dispatch();
    }
    try {
      if (action.kind === 'item') {
        const result = await run(permission, (stillAllowed) => perform(stillAllowed, () => cancelLiveItem(action.orderId, action.itemId, payload.amount, payload.reason, payload.key)));
        if (!result) return;
        for (const request of result.refundRequests) {
          client.setQueryData([...liveRefundKey(actor.sessionGeneration), 'cancellation', request.id], result);
        }
        setRequests(result.refundRequests.map((request) => request.id));
      } else if (action.kind === 'order') {
        if (!await run(permission, (stillAllowed) => perform(stillAllowed, () => cancelLiveOrder(action.orderId, payload.reason)))) return;
      } else if (!await run(permission, (stillAllowed) => perform(stillAllowed, () => createLiveAdjustment(action.source, payload.amount, payload.reason, payload.key)))) return;
      try {
        sessionStorage.removeItem(storageKey);
        localStorage.removeItem(storageKey);
      } catch { /* Retain the recovery marker if storage is unavailable. */ }
      setOutcome('done');
    } catch (error) {
      if (!frozen && error instanceof ApiError && error.status >= 400 && error.status < 500) {
        attempt.current = null;
      setHasAttempt(false);
        setOutcome('refused');
      } else setOutcome('unknown');
    }
  }
  if (max < 1 && !open) return null;
  return <>
    <Button variant="subtle" color={action.kind === 'adjustment' ? undefined : 'red'} disabled={max < 1}
      onClick={openAction}>{t(`live.${actionName}`)}{action.kind === 'adjustment' ? ` · ${action.label}` : ''}</Button>
    <Modal opened={open} onClose={() => { if (!busy) setOpen(false); }} title={t(`live.${actionName}`)} closeOnClickOutside={!busy}>
      <Stack>
        {outcome && <Alert>{t(`live.${outcome}`)}</Alert>}
        {requests.length > 0 && <Group>{requests.map((id) =>
          <Anchor key={id} component={Link} href={`/portal/sales/refunds?request=${id}`}>{t('live.request')} #{id}</Anchor>)}</Group>}
        {outcome !== 'done' && <>
          {action.kind !== 'order' && <NumberInput allowDecimal={false} min={1} max={max} value={amount}
            disabled={frozen || busy} onChange={setAmount} label={t(action.kind === 'item' ? 'live.quantity' : 'live.amount')} />}
          <TextInput maxLength={255} value={reason} disabled={frozen || busy} onChange={(event) => setReason(event.currentTarget.value)}
            label={t('live.reason')} />
          <Button loading={busy} disabled={(!allowed && !frozen) || (frozen && (action.kind === 'order' || !hasAttempt))} onClick={() => void submit()}>
            {t(frozen ? 'live.retrySame' : `live.${actionName}`)}
          </Button>
        </>}
      </Stack>
    </Modal>
  </>;
}
