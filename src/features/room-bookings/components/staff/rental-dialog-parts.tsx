'use client';

import { useId, type ReactNode } from 'react';
import { Button, Stack, Text, type ButtonProps } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import classes from '../room-booking.module.css';

type ActionButtonProps = ButtonProps & {
  label: string;
  /** Translation key explaining why the button is disabled (server blocker or "coming soon"). */
  reasonKey: string | null;
  onClick?: () => void;
};

/** A dialog button; a disabled one shows its reason below and points to it with aria-describedby. */
export function ActionButton({ label, reasonKey, onClick, ...props }: ActionButtonProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  if (!reasonKey) return <Button {...props} onClick={onClick}>{label}</Button>;
  return (
    <Stack gap={4} align="flex-end">
      <Button {...props} disabled aria-describedby={reasonId}>{label}</Button>
      <Text id={reasonId} size="xs" c="dimmed">{t(reasonKey)}</Text>
    </Stack>
  );
}

/** D9 message line of the sub-dialogs: empty by default, API errors only. */
export function FeedbackLine({ message }: { message: string | null }) {
  return <Text size="sm" c="var(--cafe-status-error)" role="alert" mih="1.25rem">{message}</Text>;
}

export function DetailRows({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className={classes.detailList}>
      {rows.map(([label, value]) => <div key={label} className={classes.detailRow}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}
