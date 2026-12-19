import { Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEventRange } from '@/shared/lib/format-event-time';
import { CafeIcon, type CafeIconName } from '@/shared/ui/cafe-icon';
import classes from './event-bookings.module.css';

export function BookingEventTime({ startsAt, endsAt }: { startsAt: string; endsAt: string }) {
  const { i18n } = useTranslation('bookings');
  const { startDate, endDate, startTime, endTime } = formatEventRange(startsAt, endsAt, i18n.language);
  return (
    <Group gap="xs" align="baseline" wrap="nowrap">
      <CafeIcon name="calendar" />
      <Text size="sm">
        <time dateTime={startsAt}>{startDate} {startTime}</time>
        {' – '}
        <time dateTime={endsAt}>{endDate !== startDate && `${endDate} `}{endTime}</time>
        {' (GMT+7)'}
      </Text>
    </Group>
  );
}

type Fact = { label: string; value: ReactNode; icon?: CafeIconName };

export function BookingFacts({ facts, columns = false }: { facts: Fact[]; columns?: boolean }) {
  return (
    <dl className={columns ? classes.factColumns : classes.factRows}>
      {facts.map(({ label, value, icon }) => (
        <div key={label} className={classes.fact}>
          <dt>{icon && <CafeIcon name={icon} />}{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
