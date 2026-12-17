import { Badge, Group, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { formatEventTime } from '@/shared/lib/format-event-time';
import { useFormatMoney } from '@/shared/hooks/use-format-money';
import type { PublicProgram } from '../api/public-programs.api';

export function ProgramFacts({ program }: { program: PublicProgram }) {
  const { t, i18n } = useTranslation('publicEvents');
  const money = useFormatMoney();
  return <Stack gap="xs">
    <Group gap="xs"><Badge variant="light">{t(program.kind)}</Badge><Badge variant="outline">{t(program.publicationState)}</Badge></Group>
    <Text size="sm">{formatEventTime(program.startsAt, i18n.language)} – {formatEventTime(program.endsAt, i18n.language)} (GMT+7)</Text>
    {program.kind === 'RECURRING' ? <Text>{t('freeEntry')}</Text> : <>
      <Text>{t('surcharge', { amount: money(program.surchargePerPerson) })}</Text>
      {program.availability && <Text>{t('remaining', { places: program.availability.remaining })}</Text>}
      {program.registrationClosedReason && <Text c="dimmed">{t('closed.' + program.registrationClosedReason)}</Text>}
    </>}
  </Stack>;
}
