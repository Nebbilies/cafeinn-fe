'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Group, Paper, Select, Stack, Text, TextInput, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { isCurrentSession } from '../../auth/api/session-scope';
import { ApiError } from '../../../shared/api/api-error';
import { useSingleFlightState } from '../../../shared/hooks/use-single-flight';
import { recordDrawerMovement } from '../api/drawer-live.api';
import { drawerAttemptKey, readDrawerAttempt } from '../drawer-recovery';
import { ShiftDispatchBlocked, shiftWriteOptions, type ShiftActor } from '../shift-write';
import { amountOf, typedAmount } from '../shift-view';
import { drawerInput, type DrawerInput } from '../schemas/shift-live.schema';
import { AmountInput } from './amount-input';
import { CashRow } from './cash-rows';
import classes from './live-shifts.module.css';
import cashClasses from './shifts.module.css';

export function DrawerMovementForm({ actor, shiftId, disabled, onRecorded, layoutClass }: {
  actor: ShiftActor;
  shiftId?: number;
  disabled: boolean;
  onRecorded: () => Promise<unknown>;
  layoutClass?: string;
}) {
  const { t } = useTranslation('shifts');
  const money = useFormatMoney();
  const client = useQueryClient();
  const storageKey = drawerAttemptKey(actor.id);
  const [attempt, setAttempt] = useState(() => {
    try { return readDrawerAttempt(sessionStorage.getItem(storageKey), actor.id); } catch { return null; }
  });
  const [amount, setAmount] = useState(typedAmount(''));
  const [reason, setReason] = useState('');
  const [kind, setKind] = useState<DrawerInput['kind']>('CASH_IN');
  const [message, setMessage] = useState<string>();
  const request = useMutation(shiftWriteOptions(client, actor, recordDrawerMovement));
  const { run, busy } = useSingleFlightState();
  const authorized = () => isCurrentSession(client, actor.id, actor.sessionGeneration, 'sales.manage');

  function retain(input: DrawerInput | null) {
    setAttempt(input);
    try {
      if (input) sessionStorage.setItem(storageKey, JSON.stringify({ employeeId: actor.id, input }));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The mounted form still retains the original attempt.
    }
  }

  async function send(input: DrawerInput) {
    if (!authorized()) return;
    retain(input);
    setMessage(undefined);
    try {
      const movement = await request.mutateAsync(input);
      if (movement.employeeId !== actor.id) throw new Error('Unexpected drawer movement employee');
      if (!authorized()) return;
      retain(null);
      setAmount(typedAmount(''));
      setReason('');
      setMessage('live.drawerRecorded');
      await onRecorded();
    } catch (error) {
      if (!authorized()) return;
      if (error instanceof ShiftDispatchBlocked) {
        setMessage(error.reason === 'offline' ? 'live.offlineWrite' : 'live.forbidden');
      } else if (error instanceof ApiError && error.status < 500 &&
        ![401, 403, 408, 429].includes(error.status) && error.code !== 'SHIFT_WRITE_CONFLICT') {
        retain(null);
        setMessage(error.code === 'SHIFT_REQUEST_CONFLICT' ? 'live.drawerConflict' : 'live.drawerRejected');
        await onRecorded();
      } else {
        setMessage('live.drawerUnknown');
      }
    }
  }

  async function submit() {
    if (shiftId === undefined || disabled || attempt) return;
    const input = drawerInput.safeParse({ requestId: crypto.randomUUID(), shiftId, kind, amount: amountOf(amount), reason });
    if (input.success) await send(input.data);
  }

  if (!attempt && shiftId === undefined && !message) return null;
  const value = amountOf(amount);
  return <Paper withBorder className={layoutClass ? `${classes.panel} ${layoutClass}` : classes.panel}><Stack gap="sm">
    <Title order={3} size="h5">{t('live.drawerTitle')}</Title>
    {message && <Alert role="status" color={message === 'live.drawerRecorded' ? 'success' : 'warning'} icon={<CafeIcon name="info" />}>{t(message)}</Alert>}
    {attempt ? <Stack gap="sm">
      <dl className={cashClasses.rows}>
        <CashRow label={t('live.drawerKind')}>{t(attempt.kind === 'CASH_IN' ? 'live.cashIn' : 'live.cashOut')}</CashRow>
        <CashRow label={t('live.drawerAmount')}>{money(attempt.amount)}</CashRow>
      </dl>
      <div className={classes.explanation}>
        <Title order={4} size="h6">{t('live.drawerReason')}</Title>
        <Text size="sm">{attempt.reason}</Text>
      </div>
      <Group>
        <Button className={classes.cta} disabled={busy} onClick={() => void run(() => send(attempt))}>
          {t('live.drawerReplay', { id: attempt.shiftId })}
        </Button>
      </Group>
    </Stack> : shiftId !== undefined && <Stack>
      <Select label={t('live.drawerKind')} allowDeselect={false} value={kind} disabled={busy || disabled}
        onChange={value => { if (value === 'CASH_IN' || value === 'CASH_OUT') setKind(value); }}
        data={[{ value: 'CASH_IN', label: t('live.cashIn') }, { value: 'CASH_OUT', label: t('live.cashOut') }]} />
      <AmountInput label={t('live.drawerAmount')} value={amount} disabled={busy || disabled} onChange={setAmount} required />
      <TextInput label={t('live.drawerReason')} value={reason} maxLength={255}
        disabled={busy || disabled} onChange={event => setReason(event.currentTarget.value)} required />
      <Group><Button className={classes.cta} disabled={busy || disabled || value === null || value < 1 || value > 4_294_967_295 || !reason.trim()}
        onClick={() => void run(submit)}>{t('live.drawerSubmit')}</Button></Group>
    </Stack>}
  </Stack></Paper>;
}
