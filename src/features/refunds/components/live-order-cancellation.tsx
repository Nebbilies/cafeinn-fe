'use client';

import { useRef, useState } from 'react';
import { Alert, Button, Modal, Stack, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ApiError } from '@/shared/api/api-error';
import { sessionQuery } from '../../auth/api/auth.api';
import { readLiveOrder } from '../../orders';
import { cancelLiveOrder } from '../api/refunds-live.api';
import { useLiveRefundWrite } from '../hooks/use-live-refund-write';

const pendingSchema = z.object({ orderId: z.int().positive(), token: z.uuid() });
type Pending = z.infer<typeof pendingSchema>;
const permission = 'sales.manage';

function readPending(key: string): Pending | null {
  const parsed = pendingSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'));
  return parsed.success ? parsed.data : null;
}

function withCancellationLock<T>(key: string, operation: () => Promise<T>) {
  return navigator.locks
    ? navigator.locks.request(key, { ifAvailable: true }, (lock) => lock ? operation() : undefined)
    : operation();
}

export function LiveOrderCancellation({ orderId, contextKey }: { orderId: number | null; contextKey: string }) {
  const actor = useQuery(sessionQuery).data;
  if (!actor?.permissions.includes(permission)) return null;
  const scope = actor.sessionId ?? actor.loginMarker ?? actor.sessionGeneration;
  return <Cancellation key={`${actor.sessionGeneration}:${contextKey}`} orderId={orderId}
    storageKey={`cafeinn.live-order-cancel.${actor.id}.${scope}.${contextKey}`} />;
}

function Cancellation({ orderId, storageKey }: { orderId: number | null; storageKey: string }) {
  const { t } = useTranslation('refunds');
  const { busy, run } = useLiveRefundWrite();
  const [pending, setPending] = useState(() => {
    try { return readPending(storageKey); } catch { return null; }
  });
  const [target, setTarget] = useState<number>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string>();
  const [blocked, setBlocked] = useState(false);
  const guard = useRef(false);

  function clear(operation: Pending) {
    if (readPending(storageKey)?.token === operation.token) localStorage.removeItem(storageKey);
  }

  async function check(operation: Pending) {
    setNotice('live.cancelUnconfirmed');
    try {
      const result = await run(permission, (stillAllowed) => withCancellationLock(storageKey, async () => {
        const order = await readLiveOrder(operation.orderId);
        if (!stillAllowed() || order.id !== operation.orderId || readPending(storageKey)?.token !== operation.token) return;
        if (order.status === 'CANCELLED') {
          clear(operation);
          return 'cancelled';
        }
        if (order.paidAmount > 0 || order.status === 'PAID') return 'cancelHasCollections';
        if (order.surchargeAmount > 0 || order.roomCharge > 0) return 'cancelHasCharges';
        if (order.items.some((item) => item.preparedQuantity > 0)) return 'cancelHasPrepared';
        if (order.status !== 'OPEN') return;
        clear(operation);
        return 'cancelOpen';
      }));
      if (!result) return;
      setNotice(`live.${result}`);
      setBlocked(result !== 'cancelOpen');
      if (result === 'cancelOpen' || result === 'cancelled') setPending(null);
    } catch { /* Keep the same pending record for the next read. */ }
  }

  function open() {
    try {
      const operation = readPending(storageKey);
      setPending(operation);
      setTarget(operation?.orderId ?? orderId ?? undefined);
      setReason('');
      setBlocked(false);
      setNotice(operation ? 'live.cancelUnconfirmed' : undefined);
      if (operation) void check(operation);
    } catch {
      setTarget(orderId ?? undefined);
      setBlocked(true);
      setNotice('live.cancelUnconfirmed');
    }
  }

  async function submit() {
    const selectedOrderId = target;
    if (!selectedOrderId || selectedOrderId !== orderId || !reason.trim() || pending || blocked || busy || guard.current) return;
    guard.current = true;
    const operation: Pending = { orderId: selectedOrderId, token: crypto.randomUUID() };
    let dispatched: Pending | undefined;
    try {
      const result = await run(permission, (stillAllowed) => {
        async function write() {
          if (!stillAllowed()) return;
          const existing = readPending(storageKey);
          if (existing) return { existing };
          localStorage.setItem(storageKey, JSON.stringify(operation));
          dispatched = operation;
          try {
            await cancelLiveOrder(operation.orderId, reason.trim());
            if (stillAllowed()) clear(operation);
            return { cancelled: true };
          } catch (error) {
            if (error instanceof ApiError && error.status >= 400 && error.status < 500 && stillAllowed()) clear(operation);
            throw error;
          }
        }
        return withCancellationLock(storageKey, write);
      });
      if (result?.existing) {
        setTarget(result.existing.orderId);
        setPending(result.existing);
        await check(result.existing);
      } else if (result?.cancelled) {
        setBlocked(true);
        setNotice('live.cancelled');
      }
    } catch (error) {
      if (dispatched && !(error instanceof ApiError && error.status >= 400 && error.status < 500)) {
        setPending(dispatched);
        await check(dispatched);
      } else {
        setBlocked(true);
        setNotice('live.refused');
      }
    } finally {
      guard.current = false;
    }
  }

  if (orderId === null && !pending && target === undefined) return null;
  return <>
    {(orderId !== null || pending) && <Button variant="subtle" color="red" onClick={open}>{t('live.cancelOrder')}</Button>}
    <Modal opened={target !== undefined} onClose={() => { if (!busy) setTarget(undefined); }}
      title={`${t('live.cancelOrder')} #${target ?? ''}`} closeOnClickOutside={!busy} closeOnEscape={!busy}>
      <Stack>
        {notice && <Alert role="status">{t(notice)}</Alert>}
        {pending && <Button loading={busy} onClick={() => void check(pending)}>{t('live.checkOrder')}</Button>}
        {!pending && !blocked && target === orderId && <>
          <TextInput maxLength={255} label={t('live.reason')} value={reason} disabled={busy}
            onChange={(event) => setReason(event.currentTarget.value)} />
          <Button loading={busy} disabled={!reason.trim()} onClick={() => void submit()}>{t('live.cancelOrder')}</Button>
        </>}
      </Stack>
    </Modal>
  </>;
}
