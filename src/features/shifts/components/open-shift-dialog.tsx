'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { orderKeys } from '@/features/orders';
import type { CurrentShift } from '@/features/orders/schemas/order.schema';
import { ApiError } from '@/shared/api/api-error';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { ShiftError } from '../api/shift-error';
import { shiftErrorKey } from '../api/shifts.queries';
import { useOpeningPreview } from '../hooks/use-opening-preview';
import { useOpenShift } from '../hooks/use-shift-mutations';
import type { OpeningPreview } from '../schemas/shift.schema';
import { amountInvalid, amountOf, formattedAmount, formatShiftTime, openingCash, quickTopUps, typedAmount, type AmountField } from '../shift-view';
import { AmountInput } from './amount-input';
import { BacklogList } from './backlog-list';
import { CashRow } from './cash-rows';
import classes from './shifts.module.css';

type OpenedShift = NonNullable<CurrentShift['shift']>;
type OpenShiftDialogProps = {
  opened: boolean;
  onClose: () => void;
  onOpened: (shift: OpenedShift) => void;
  /** S4: someone else opened first; the page shows that shift. */
  onAlreadyOpen: (shift: OpenedShift) => void;
};

/** BH01 "Mở ca thu ngân": opening cash and the handover, accepted in one step (S3, S4). */
export function OpenShiftDialog({ opened, ...props }: OpenShiftDialogProps) {
  const { t } = useTranslation('shifts');
  return (
    <Modal opened={opened} onClose={props.onClose} size={560} centered title={t('open.title')} closeButtonProps={{ 'aria-label': t('closeDialog') }}>
      <OpenShiftBody {...props} />
    </Modal>
  );
}

type BodyProps = Omit<OpenShiftDialogProps, 'opened'>;

function OpenShiftBody(props: BodyProps) {
  const { t } = useTranslation('shifts');
  const client = useQueryClient();
  const preview = useOpeningPreview();
  // S4 before anything was typed: the page reads the current shift again and replaces this dialog.
  const alreadyOpen = preview.error instanceof ShiftError && preview.error.code === 'SHIFT_ALREADY_OPEN';
  useEffect(() => {
    if (alreadyOpen) void client.invalidateQueries({ queryKey: orderKeys.shift });
  }, [alreadyOpen, client]);

  if (preview.isError) {
    return (
      <Stack gap="sm" align="flex-start" role="alert">
        <Text size="sm">{t(shiftErrorKey(preview.error))}</Text>
        <Button variant="default" size="sm" onClick={() => preview.refetch()}>{t('retry')}</Button>
      </Stack>
    );
  }
  // Confirming accepts the backlog as it is now, so an older cached one is not shown first.
  if (!preview.data || (preview.isFetching && !preview.isFetchedAfterMount)) {
    return <Group justify="center" py="xl"><Loader size="sm" aria-label={t('loading')} /></Group>;
  }
  return <OpenShiftForm {...props} preview={preview.data} />;
}

function OpenShiftForm({ preview, onClose, onOpened, onAlreadyOpen }: BodyProps & { preview: OpeningPreview }) {
  const { t, i18n } = useTranslation('shifts');
  const formatMoney = useFormatMoney();
  const openShift = useOpenShift();
  const [topUp, setTopUp] = useState<AmountField>({ text: '0', invalidPaste: false });
  const [error, setError] = useState<string | null>(null);
  // The pending state renders a tick after mutate(), so a fast double click would send twice.
  const sending = useRef(false);
  // One request id per user action; kept after a network error so the retry is the same action.
  const requestId = useRef<string | null>(null);
  const amount = amountOf(topUp);
  const total = openingCash(preview.handoverCash, amount);
  const running = openShift.isPending || openShift.isSuccess;

  const change = (value: AmountField) => {
    setTopUp(value);
    setError(null);
    requestId.current = null;
  };

  const submit = () => {
    if (amount === null || sending.current) return;
    sending.current = true;
    requestId.current ??= crypto.randomUUID();
    setError(null);
    openShift.mutateAsync({ previousShiftId: preview.previous?.id ?? null, topUp: amount, requestId: requestId.current })
      .then(({ shift }) => { if (shift) onOpened(shift); })
      .catch((caught: unknown) => {
        sending.current = false;
        if (caught instanceof ApiError) requestId.current = null;
        if (caught instanceof ShiftError && caught.current) { onAlreadyOpen(caught.current); return; }
        setError(t(shiftErrorKey(caught)));
      });
  };

  return (
    <Stack gap="md">
      {preview.previous ? (
        <div className={classes.previousShift}>
          <strong>{t('open.previous', { code: preview.previous.code })}</strong>
          <span className={classes.shiftContext}>
            <span>{t('identity.openedBy', { name: preview.previous.employeeName })}</span>
            <span>{t('identity.closedAt', { time: formatShiftTime(preview.previous.closedAt) })}</span>
          </span>
        </div>
      ) : <Text size="sm" c="dimmed">{t('open.first')}</Text>}
      <dl className={classes.rows}>
        <CashRow label={t('open.handover')}>{formatMoney(preview.handoverCash)}</CashRow>
      </dl>
      <AmountInput label={t('open.topUp')} value={topUp} disabled={running} onChange={change} />
      <fieldset className={classes.quickAmounts} aria-label={t('open.quickAmounts')}>
        {quickTopUps.map((value) => (
          <Button key={value} size="xs" variant="default" disabled={running} onClick={() => change(formattedAmount(typedAmount(String(value)), i18n.language))}>
            {formatMoney(value)}
          </Button>
        ))}
      </fieldset>
      <dl className={`${classes.rows} ${classes.cashFocus}`} aria-live="polite">
        <CashRow label={t('cash.opening')} strong>{total === null ? '—' : formatMoney(total)}</CashRow>
      </dl>
      <section className={classes.handover} aria-label={t('open.backlog')}>
        <h3 className={classes.sectionTitle}>{t('open.backlog')}</h3>
        {preview.backlog.length > 0 ? (
          <div className={classes.handoverList} role="group" aria-label={t('open.backlog')} tabIndex={0}>
            <BacklogList entries={preview.backlog} collapsed />
          </div>
        ) : <BacklogList entries={preview.backlog} />}
      </section>
      {error && <Text className={classes.error} role="alert">{error}</Text>}
      {amount === null && !amountInvalid(topUp) && <Text className={classes.meta}>{t('open.enterTopUp')}</Text>}
      <Group className={classes.dialogActions}>
        <Button variant="default" size="sm" disabled={running} onClick={onClose} data-autofocus>{t('closeDialog')}</Button>
        <Button size="sm" disabled={amount === null} loading={running} onClick={submit}>{t('open.confirm')}</Button>
      </Group>
    </Stack>
  );
}
