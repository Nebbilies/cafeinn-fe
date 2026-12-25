'use client';

import { useId, useRef, useState } from 'react';
import { Alert, Button, Modal, Stack, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ApiError } from '@/shared/api/api-error';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { sessionQuery } from '@/features/auth/api/auth.api';
import { readLiveOrder } from '@/features/orders';
import { cancelLiveOrder } from '../api/refunds-live.api';
import { useLiveRefundWrite } from '../hooks/use-live-refund-write';
import classes from './live-finance.module.css';

const pendingSchema = z.object({ orderId: z.int().positive(), token: z.uuid() });
type Pending = z.infer<typeof pendingSchema>;
type SelectedPending = Pending & { storageKey: string };
const permission = 'sales.manage';

function readPending(key: string): Pending | null {
  const parsed = pendingSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'));
  return parsed.success ? parsed.data : null;
}

function listPending(context: string): SelectedPending[] {
  try {
    return Object.keys(localStorage).filter((key) => key === context || key.startsWith(context + ':order:'))
      .flatMap((storageKey) => {
        const operation = readPending(storageKey);
        return operation ? [{ ...operation, storageKey }] : [];
      });
  } catch { return []; }
}

function withCancellationLock<T>(key: string, operation: () => Promise<T>) {
  return navigator.locks
    ? navigator.locks.request(key, { ifAvailable: true }, (lock) => lock ? operation() : undefined)
    : operation();
}

export function LiveOrderCancellation({ orderId, contextKey, hasPreparedItems = false }: {
  orderId: number | null; contextKey: string; hasPreparedItems?: boolean;
}) {
  const actor = useQuery(sessionQuery).data;
  if (!actor?.permissions.includes(permission)) return null;
  const scope = actor.sessionId ?? actor.loginMarker ?? actor.sessionGeneration;
  return <Cancellation key={`${actor.sessionGeneration}:${contextKey}`} orderId={orderId} hasPreparedItems={hasPreparedItems}
    contextStorage={`cafeinn.live-order-cancel.${actor.id}.${scope}.${contextKey}`} />;
}

function Cancellation({ orderId, contextStorage, hasPreparedItems }: {
  orderId: number | null; contextStorage: string; hasPreparedItems: boolean;
}) {
  const { t } = useTranslation('refunds');
  const { busy, run, current } = useLiveRefundWrite();
  const [pending, setPending] = useState<SelectedPending | null>(null);
  const recoveries = listPending(contextStorage);
  const [target, setTarget] = useState<number>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string>();
  const [blocked, setBlocked] = useState(false);
  const guard = useRef(false);
  const preparedReason = useId();

  function clear(operation: SelectedPending) {
    if (readPending(operation.storageKey)?.token === operation.token) localStorage.removeItem(operation.storageKey);
  }

  async function check(operation: SelectedPending) {
    setNotice('live.cancelUnconfirmed');
    try {
      const result = await run(permission, (stillAllowed) => withCancellationLock(operation.storageKey, async () => {
        const order = await readLiveOrder(operation.orderId);
        if (!stillAllowed() || order.id !== operation.orderId || readPending(operation.storageKey)?.token !== operation.token) return;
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
      if (!result || !current(permission)) return;
      setNotice(`live.${result}`);
      setBlocked(result !== 'cancelOpen');
      if (result === 'cancelOpen' || result === 'cancelled') setPending(null);
    } catch { /* Keep the same pending record for the next read. */ }
  }

  function open(selected?: SelectedPending) {
    try {
      const operation = selected ?? listPending(contextStorage).find((entry) => entry.orderId === orderId) ?? null;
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
    if (!selectedOrderId || selectedOrderId !== orderId || !reason.trim() || pending || blocked || hasPreparedItems || busy || guard.current) return;
    guard.current = true;
    const storageKey = `${contextStorage}:order:${selectedOrderId}`;
    const operation: SelectedPending = { orderId: selectedOrderId, token: crypto.randomUUID(), storageKey };
    let dispatched: SelectedPending | undefined;
    try {
      const result = await run(permission, (stillAllowed) => {
        async function write() {
          if (!stillAllowed()) return;
          const existing = listPending(contextStorage).find((entry) => entry.orderId === selectedOrderId);
          if (existing) return { existing };
          localStorage.setItem(storageKey, JSON.stringify({ orderId: operation.orderId, token: operation.token }));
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
      if (!current(permission)) return;
      if (result?.existing) {
        setTarget(result.existing.orderId);
        setPending(result.existing);
        await check(result.existing);
      } else if (result?.cancelled) {
        setBlocked(true);
        setNotice('live.cancelled');
      }
    } catch (error) {
      if (!current(permission)) return;
      if (dispatched && !(error instanceof ApiError && error.status >= 400 && error.status < 500)) {
        setPending(dispatched);
        await check(dispatched);
      } else {
        setBlocked(true);
        setNotice(error instanceof ApiError && error.code === 'ORDER_HAS_PREPARED_ITEMS' ? 'live.cancelHasPrepared' : 'live.refused');
      }
    } finally {
      guard.current = false;
    }
  }

  if (orderId === null && recoveries.length === 0 && target === undefined) return null;
  return <>
    {orderId !== null && hasPreparedItems && <Alert id={preparedReason} color="warning" icon={<CafeIcon name="info" />}>
      {t('live.cancelHasPrepared')}
    </Alert>}
    {orderId !== null && <Button variant="subtle" color="error" leftSection={<CafeIcon name="trash" />}
      disabled={hasPreparedItems} aria-describedby={hasPreparedItems ? preparedReason : undefined}
      onClick={() => open()}>{t('live.cancelOrder')}</Button>}
    {recoveries.filter((entry) => entry.orderId !== orderId || hasPreparedItems).map((entry) =>
      <Button key={entry.storageKey} variant="subtle" onClick={() => open(entry)}>{t('live.checkOrder')} #{entry.orderId}</Button>)}
    <Modal opened={target !== undefined} onClose={() => { if (!busy) setTarget(undefined); }} withCloseButton={!busy}
      title={`${t('live.cancelOrder')} #${target ?? ''}`} closeOnClickOutside={!busy} closeOnEscape={!busy}
      classNames={{ content: classes.modal, body: classes.modalBody }}>
      <Stack>
        {notice && <Alert role="status" color={notice === 'live.cancelled' ? 'success' : 'warning'}
          icon={<CafeIcon name="info" />}>{t(notice)}</Alert>}
        {hasPreparedItems && target === orderId && !notice && <Alert color="warning">{t('live.cancelHasPrepared')}</Alert>}
        {pending && <Button loading={busy} onClick={() => void check(pending)}>{t('live.checkOrder')}</Button>}
        {!pending && !blocked && !hasPreparedItems && target === orderId && <>
          <TextInput maxLength={255} label={t('live.reason')} value={reason} disabled={busy}
            onChange={(event) => setReason(event.currentTarget.value)} />
          <Button className={classes.cta} color="error" loading={busy} disabled={!reason.trim()}
            onClick={() => void submit()}>{t('live.cancelOrder')}</Button>
        </>}
      </Stack>
    </Modal>
  </>;
}
