'use client';

import { Fragment, useEffect, useId, useState, type ReactNode } from 'react';
import { Button, Group, Stack, Text, Textarea, type ButtonProps } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { OpenShiftLink } from '@/features/shifts';
import { liveRoomsEnabled, liveShiftsEnabled } from '@/shared/config/env';
import { apiErrorCode } from '../../api/room-bookings.queries';
import { createResultGate, splitDialogButtons } from '../../rental-view';
import classes from '../room-booking.module.css';

export type DialogAction = {
  id: string;
  label: string;
  /** Translation key explaining why the button is disabled (server blocker or "coming soon"). */
  reasonKey: string | null;
  onClick?: () => void;
  buttonProps?: ButtonProps & { 'data-autofocus'?: boolean };
};

/**
 * BH10 action area: one caption line above the buttons with the reason of every disabled button
 * ("Thanh toán: Sắp ra mắt · Xác nhận phòng sẵn sàng: Chưa thu tiền"), each part pointed to by its
 * button's aria-describedby; then the buttons, right-aligned, in the rows of splitDialogButtons
 * with the close button at the end.
 */
export function DialogActions({ actions, closeButton, primaryAction }: {
  actions: DialogAction[];
  closeButton: ReactNode;
  primaryAction?: string | null;
}) {
  const { t } = useTranslation();
  const baseId = useId();
  const reasonId = (id: string) => `${baseId}-${id}-reason`;
  const actionButton = (action: DialogAction) => (
    <Button
      key={action.id}
      variant="default"
      size="sm"
      {...action.buttonProps}
      disabled={action.reasonKey !== null || action.buttonProps?.disabled}
      aria-describedby={action.reasonKey ? reasonId(action.id) : undefined}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
  if (primaryAction !== undefined) {
    const primary = actions.find((action) => action.id === primaryAction);
    const secondary = actions.filter((action) => action.id !== primaryAction);
    const renderAction = (action: DialogAction) => (
      <Stack gap={4} key={action.id} className={classes.rentalAction}>
        {actionButton(action)}
        {action.reasonKey && <Text id={reasonId(action.id)} size="xs" c="dimmed">{t(action.reasonKey)}</Text>}
      </Stack>
    );
    return (
      <Stack gap="sm" className={classes.rentalFooter}>
        {secondary.length > 0 && <Group gap="xs" align="flex-start">{secondary.map(renderAction)}</Group>}
        <Group justify="flex-end" gap="xs" align="flex-start">
          {closeButton}
          {primary && renderAction(primary)}
        </Group>
      </Stack>
    );
  }
  const blocked = actions.filter((action) => action.reasonKey);
  const rows = splitDialogButtons(actions);
  return (
    <Stack gap="xs">
      {blocked.length > 0 && (
        <Text size="xs" c="dimmed" ta="right">
          {blocked.map((action, index) => (
            <Fragment key={action.id}>
              {index > 0 && ' · '}
              <span id={reasonId(action.id)}>{t('roomBookings.rental.disabledReason', { action: action.label, reason: t(action.reasonKey!) })}</span>
            </Fragment>
          ))}
        </Text>
      )}
      {rows.map((row, index) => (
        <Group key={row.map((action) => action.id).join('-')} justify="flex-end" gap="sm">
          {row.map(actionButton)}
          {index === rows.length - 1 && closeButton}
        </Group>
      ))}
    </Stack>
  );
}

/** Content title of BH10 (Figma): the room line, which replaces the "Phòng" row. */
export function DialogRoomTitle({ room }: { room: { code: string; name: string } }) {
  return <Text component="h2" fz="lg" fw={600} m={0}>{room.code} · {room.name}</Text>;
}

/** D9 message line of the sub-dialogs: empty by default, API errors only, with the link that resolves one. */
export function FeedbackLine({ message, action }: { message: string | null; action?: ReactNode }) {
  return <Text size="sm" c="var(--cafe-status-error)" role="alert" mih="1.25rem">{message}{action && <> {action}</>}</Text>;
}

/** Offer the appropriate shift destination after checkout rejects a closed shift. */
export function ShiftClosedAction({ error, rentalId }: { error: unknown; rentalId?: number }) {
  const { t } = useTranslation();
  if (apiErrorCode(error) !== 'SHIFT_NOT_OPEN') return null;
  return liveRoomsEnabled && !liveShiftsEnabled ? <Text span size="sm" c="dimmed">{t('roomBookings.rental.shiftClosedLive')}</Text> : <OpenShiftLink source={liveRoomsEnabled ? 'live' : 'fixture'}
    returnTo={rentalId === undefined ? undefined : `/portal/study-room-bookings?rental=${rentalId}`} />;
}

/** D23: optional reason of an extension or transfer, at most 255 characters; an empty one is not sent. */
export function ChangeReasonField({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  const { t } = useTranslation();
  return (
    <Textarea
      size="md" label={t('roomBookings.rental.reason.label')} placeholder={t('roomBookings.rental.reason.placeholder')}
      autosize minRows={2} maxRows={4} maxLength={255} value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}

/**
 * A result gate for what is open now: a new session whenever `openKey` changes (another rental, another
 * walk-in) and none while it is null or after unmount. Wrap the success handler with `guard` when sending.
 */
export function useResultGate(openKey: unknown) {
  const [gate] = useState(createResultGate);
  useEffect(() => {
    if (openKey === null || openKey === undefined) return;
    gate.open();
    return () => gate.close();
  }, [gate, openKey]);
  return gate;
}

export function DetailRows({ rows, className }: { rows: [label: string, value: ReactNode][]; className?: string }) {
  return (
    <dl className={className ? `${classes.detailList} ${className}` : classes.detailList}>
      {rows.map(([label, value]) => <div key={label} className={classes.detailRow}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}
