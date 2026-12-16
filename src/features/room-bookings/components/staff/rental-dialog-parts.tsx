'use client';

import { Fragment, useId, type ReactNode } from 'react';
import { Button, Group, Stack, Text, type ButtonProps } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { splitDialogButtons } from '../../rental-view';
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
export function DialogActions({ actions, closeButton }: { actions: DialogAction[]; closeButton: ReactNode }) {
  const { t } = useTranslation();
  const baseId = useId();
  const reasonId = (id: string) => `${baseId}-${id}-reason`;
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
        <Group key={row.map((action) => action.label).join(' · ')} justify="flex-end" gap="sm">
          {row.map((action) => (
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
          ))}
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

export function DetailRows({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className={classes.detailList}>
      {rows.map(([label, value]) => <div key={label} className={classes.detailRow}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}
