'use client';

import { useRef, useState } from 'react';
import { Alert, Button, Checkbox, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import { shiftErrorKey } from '../api/shifts.queries';
import { useClosingPreview } from '../hooks/use-closing-preview';
import { useCloseShift } from '../hooks/use-shift-mutations';
import type { ClosedShift, ClosingPreview } from '../schemas/shift.schema';
import { amountInvalid, amountOf, backlogConfirmed, cashDifference, closeState, expectedCashChange, signedMoney, type AmountField } from '../shift-view';
import { AmountInput } from './amount-input';
import { BacklogList } from './backlog-list';
import { CashRow, CashRows } from './cash-rows';
import { ShiftDifferenceDialog } from './shift-difference-dialog';
import classes from './shifts.module.css';

type CloseShiftFormProps = {
  shiftId: number;
  onClosed: (shift: ClosedShift) => void;
  /** Someone else closed the shift; the page moves on by itself. */
  onMessage: (text: string) => void;
};

/** BH11 "Đóng ca": the backlog, the drawer and the count (S5–S11). */
export function CloseShiftForm(props: CloseShiftFormProps) {
  const { t } = useTranslation('shifts');
  const preview = useClosingPreview(props.shiftId);
  // The form confirms the expected cash it starts with, so it never starts from an older cached one.
  if (preview.data && preview.isFetchedAfterMount) return <CloseForm {...props} preview={preview.data} />;
  if (preview.isError) {
    return (
      <Stack p="xl" gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(shiftErrorKey(preview.error))}</Text>
        <Button variant="default" size="sm" onClick={() => preview.refetch()}>{t('retry')}</Button>
      </Stack>
    );
  }
  return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
}

function CloseForm({ shiftId, preview, onClosed, onMessage }: CloseShiftFormProps & { preview: ClosingPreview }) {
  const { t } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  const closeShift = useCloseShift();
  const [count, setCount] = useState<AmountField>({ text: '', invalidPaste: false });
  const [confirmedKeys, setConfirmedKeys] = useState<string[]>([]);
  const [explanation, setExplanation] = useState('');
  // S10: the form follows the server while the drawer is counted, but closes only with the amount the user confirmed.
  const [confirmedExpected, setConfirmedExpected] = useState(preview.cash.expected);
  const [explaining, setExplaining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The pending state renders a tick after mutate(), so a fast double click would close twice.
  const sending = useRef(false);
  // One request id per user action; kept after a network error so the retry is the same action.
  const requestId = useRef<string | null>(null);

  const { cash, backlog } = preview;
  const backlogKeys = backlog.map((entry) => entry.key);
  const counted = amountOf(count);
  const difference = cashDifference(cash.expected, counted);
  const running = closeShift.isPending || closeShift.isSuccess;
  // While a request runs, the server decides about the amount that was sent.
  const cashChange = running ? null : expectedCashChange(confirmedExpected, cash.expected);
  const state = closeState({ counted, invalid: amountInvalid(count), cashChange, backlogKeys, confirmedKeys, running });

  const confirmedBacklog = backlogConfirmed(backlogKeys, confirmedKeys);
  // Return to the form if the cashier needs to review new totals or unfinished work.
  if (explaining && (cashChange || !confirmedBacklog)) setExplaining(false);

  const changed = () => { setError(null); requestId.current = null; };

  const send = () => {
    if (state.disabled || counted === null || sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    closeShift.mutateAsync({
      shiftId, countedCash: counted, explanation: difference === 0 ? null : explanation.trim(), expectedCash: confirmedExpected, backlogKeys, requestId: requestId.current,
    })
      .then(onClosed)
      .catch((caught: unknown) => {
        sending.current = false;
        const code = caught instanceof ApiError ? caught.code : null;
        if (code) requestId.current = null;
        const text = t(shiftErrorKey(caught));
        if (code === 'SHIFT_ALREADY_CLOSED') { onMessage(text); return; }
        // New totals or a new list have to be read in the form; a failed save can be retried where it is.
        if (code === 'SHIFT_TOTALS_CHANGED' || code === 'BACKLOG_NOT_CONFIRMED') setExplaining(false);
        setError(text);
      });
  };

  const submit = () => {
    if (state.disabled) return;
    setError(null);
    if (difference === 0) send();
    else setExplaining(true);
  };

  return (
    <div className={`${classes.workspace} ${classes.closeWorkspace}`}>
      <Paper withBorder radius="md" className={classes.panel} component="section" aria-label={t('close.cashTitle')}>
        <h2 className={classes.panelTitle}>{t('close.cashTitle')}</h2>
        <div className={classes.cashFocus}>
          <dl className={classes.rows}>
            <CashRow label={t('cash.expected')} strong>{formatMoney(cash.expected)}</CashRow>
          </dl>
          {cashChange && (
            <Alert color="var(--cafe-status-warning)" variant="light" icon={<CafeIcon name="info" size={18} />} p="xs">
              <Stack gap={6} align="flex-start">
                <Text size="sm">{t('close.totalsChanged', { from: formatMoney(cashChange.from), to: formatMoney(cashChange.to) })}</Text>
                <Button size="xs" variant="default" onClick={() => { setConfirmedExpected(cashChange.to); changed(); }}>{t('close.useNewTotals')}</Button>
              </Stack>
            </Alert>
          )}
          <AmountInput label={t('close.counted')} required value={count} disabled={running} onChange={(value) => { setCount(value); changed(); }} />
          <dl className={classes.rows} aria-live="polite">
            <CashRow label={t('cash.difference')} strong>{difference === null ? '—' : signedMoney(difference, formatMoney)}</CashRow>
          </dl>
        </div>
        <CashRows cash={cash} />
      </Paper>
      <Paper withBorder radius="md" className={`${classes.panel} ${classes.closeBacklog}`} component="section" aria-label={t('close.check')}>
        <h2 className={classes.panelTitle}>{t('close.check')}</h2>
        {backlog.length > 0 ? (
          <div className={classes.closeBacklogList} role="group" aria-label={t('close.check')} tabIndex={0}>
            <BacklogList entries={backlog} />
          </div>
        ) : <BacklogList entries={backlog} />}
        <div className={classes.closeFooter}>
          <div className={classes.closeActions}>
            {backlog.length > 0 && (
              <Checkbox
                label={t('close.confirmBacklog')}
                checked={confirmedBacklog}
                disabled={running}
                onChange={(event) => { setConfirmedKeys(event.currentTarget.checked ? backlogKeys : []); changed(); }}
              />
            )}
            <Button disabled={state.disabled && !running} loading={running} onClick={submit}>
              {t('close.confirm')}
            </Button>
          </div>
          {error && !explaining && !cashChange && <Text className={classes.error} role="alert">{error}</Text>}
        </div>
      </Paper>
      <ShiftDifferenceDialog
        opened={explaining && counted !== null}
        expected={cash.expected}
        counted={counted ?? 0}
        difference={difference ?? 0}
        explanation={explanation}
        sending={running}
        error={error ?? (state.reasonKey && t(state.reasonKey))}
        onExplanation={(text) => { setExplanation(text); changed(); }}
        onConfirm={send}
        onRecount={() => { setExplaining(false); setError(null); }}
      />
    </div>
  );
}
