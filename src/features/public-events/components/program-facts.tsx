import { Badge, Group, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { formatEventRange } from '@/shared/lib/format-event-time';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import { CafeIcon } from '@/shared/ui/cafe-icon';
import type { PublicProgram } from '../api/public-programs.api';
import classes from './public-events.module.css';

export function ProgramWhen({ startsAt, endsAt, contextStartsAt }: {
  startsAt: string;
  endsAt: string;
  contextStartsAt?: string;
}) {
  const { i18n } = useTranslation('publicEvents');
  const { startDate, endDate, startTime, endTime } = formatEventRange(startsAt, endsAt, i18n.language);
  const sameDay = startDate === endDate;
  const contextDate = contextStartsAt && formatEventRange(contextStartsAt, contextStartsAt, i18n.language).startDate;
  const showDate = !sameDay || startDate !== contextDate;

  return (
    <Group className={classes.when} gap="xs" align="flex-start" wrap="nowrap">
      <CafeIcon name={contextStartsAt ? 'clock' : 'calendar'} />
      <Text component="span" fz="sm">
        <time dateTime={startsAt}>{showDate && <>{startDate} </>}{startTime}</time>
        {' – '}
        <time dateTime={endsAt}>{!sameDay && <>{endDate} </>}{endTime}</time>
      </Text>
    </Group>
  );
}

export function ProgramFacts({ program }: { program: PublicProgram }) {
  const { t } = useTranslation('publicEvents');
  const money = useFormatMoney();
  const reason = program.publicationState === 'PUBLISHED' ? program.registrationClosedReason : program.publicationState;
  const canBook = program.kind === 'SPECIAL' && program.bookingAllowed && !reason;
  const remaining = program.availability?.remaining;
  const color = { CANCELLED: 'error', UPDATING: 'warning', FULL: 'neutral', ENDED: 'neutral', REGISTRATION_CLOSED: 'neutral' } as const;

  return (
    <div className={classes.facts}>
      {program.kind === 'SPECIAL' ? (
        <dl className={classes.price}>
          <dt>{t('surcharge')}</dt>
          <dd>{t('perGuest', { amount: money(program.surchargePerPerson) })}</dd>
        </dl>
      ) : <Text fz="sm" fw={600}>{t('freeEntry')}</Text>}
      {reason && <Badge className={classes.status} variant="light" color={color[reason]}>{t('closed.' + reason)}</Badge>}
      {canBook && (
        <Badge className={classes.status} variant="light" color="success">
          {remaining === undefined ? t('bookingOpen') : t('remaining', { count: remaining })}
        </Badge>
      )}
    </div>
  );
}
